// Renders sounds, lines, music and fights to .shots/audio, measures them, and draws spectrogram sheets.
//   node dev/audio-render.mjs [sfx|voice|music|scenes|all] [name,name...]
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const [what = 'all', only = ''] = process.argv.slice(2);
const names = only ? only.split(',') : null;
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, '.shots/audio');
fs.mkdirSync(out, { recursive: true });
const want = (k) => what === 'all' || what.split(',').includes(k);
const run = promisify(execFile);
const PAGES = 3;

/** At most this many ffmpegs at once: quick, but leaves the machine usable. */
const slots = 5;
let busy = 0;
const waiting = [];
async function ffmpeg(...args) {
  while (busy >= slots) await new Promise((go) => waiting.push(go));
  busy++;
  try {
    return (await run('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args], { maxBuffer: 1e8 })).stderr;
  } finally {
    busy--;
    waiting.shift()?.();
  }
}

// The page posts its renders here: far quicker than passing megabytes of base64 through the debugger.
const inbox = {
  name: 'inbox',
  configureServer(s) {
    s.middlewares.use('/__save/', (req, res) => {
      const parts = [];
      req.on('data', (d) => parts.push(d)).on('end', () => {
        fs.writeFileSync(path.join(out, path.basename(req.url)), Buffer.concat(parts));
        res.end();
      });
    });
  },
};
const vite = await createServer({ root, plugins: [inbox], server: { port: 5205, strictPort: true, hmr: false }, logLevel: 'error' });
await vite.listen();
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

/** A few pages shared by all jobs: loading one costs seconds, crowding one stalls its main thread. */
const pages = [];
let turn = 0;
const open = () => (pages[turn % PAGES] ??= load(), pages[turn++ % PAGES]);
async function load() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1500 } });
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('  page:', m.text()));
  page.on('pageerror', (e) => console.log('  page error:', e.message));
  await page.goto('http://localhost:5205/dev/audio.html');
  await page.waitForFunction(() => window.lab?.ready, null, { timeout: 60000 });
  return page;
}

const save = (file, b64) => (fs.writeFileSync(path.join(out, file), Buffer.from(b64, 'base64')), path.join(out, file));

function read(file) {
  const b = fs.readFileSync(file);
  const ch = b.readUInt16LE(22);
  const rate = b.readUInt32LE(24);
  const n = (b.length - 44) / 4 / ch;
  const c = Array.from({ length: ch }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let k = 0; k < ch; k++) c[k][i] = b.readFloatLE(44 + (i * ch + k) * 4);
  return { c, rate, n };
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j], im[i], im[j]] = [re[j], re[i], im[j], im[i]];
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k), p = i + k, q = p + len / 2;
      const x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c;
      re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
    }
  }
}

export function measure(file) {
  const { c, rate, n } = read(file);
  const m = new Float32Array(n);
  let peak = 0, dc = 0, clipped = 0, side = 0, total = 0, bad = 0;
  for (let i = 0; i < n; i++) {
    for (const d of c) {
      if (!Number.isFinite(d[i])) bad++;
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
      if (a >= 0.999) clipped++;
      m[i] += d[i] / c.length;
    }
    dc += m[i];
    if (c[1]) side += ((c[0][i] - c[1][i]) / 2) ** 2;
    total += m[i] ** 2;
  }
  const N = 4096;
  const spec = new Float64Array(N / 2);
  const step = n > rate * 8 ? N : N / 2;
  for (let s = 0; s < Math.max(1, n - N / 2); s += step) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N && s + i < n; i++) re[i] = m[s + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fft(re, im);
    for (let k = 1; k < N / 2; k++) spec[k] += re[k] ** 2 + im[k] ** 2;
  }
  let e = 0, ce = 0, lo = 0, mid = 0, hi = 0, top = 0;
  // Ears weigh by octave: a log-frequency centroid says more about "bright" than a linear one.
  for (let k = 1; k < N / 2; k++) {
    const f = (k * rate) / N;
    e += spec[k]; ce += spec[k] * Math.log2(f);
    if (f < 150) lo += spec[k]; else if (f < 1000) mid += spec[k]; else if (f < 5000) hi += spec[k]; else top += spec[k];
  }
  // What is left on a laptop: everything under 180 Hz gone, loudest 200 ms.
  const w = Math.tan((Math.PI * 180) / rate), a0 = 1 + 1.414 * w + w * w, b1 = (2 * (w * w - 1)) / a0, b2 = (1 - 1.414 * w + w * w) / a0;
  let x = m;
  for (let pass = 0; pass < 2; pass++) {
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = (x[i] - 2 * (x[i - 1] ?? 0) + (x[i - 2] ?? 0)) / a0 - b1 * (y[i - 1] ?? 0) - b2 * (y[i - 2] ?? 0);
    x = y;
  }
  let run200 = 0, small = 0;
  const w200 = Math.round(rate * 0.2);
  for (let i = 0; i < n; i++) {
    run200 += x[i] ** 2 - (i >= w200 ? x[i - w200] ** 2 : 0);
    if (run200 > small) small = run200;
  }
  const hop = Math.round(rate * 0.01);
  const env = [];
  for (let i = 0; i < n; i += hop) { let s = 0; for (let k = i; k < Math.min(n, i + hop); k++) s += m[k] ** 2; env.push(Math.sqrt(s / hop)); }
  const top10 = Math.max(...env);
  const t60 = env.findLastIndex((v) => v > top10 * 0.01) * 0.01;
  const loud = env.indexOf(top10) * 0.01;
  const gaps = env.filter((v) => v < 1e-4).length / env.length;
  return { small: 10 * Math.log10(small / w200 + 1e-12), dur: n / rate, peak, clipped, bad, dc: dc / n, centroid: 2 ** (ce / e), lo: lo / e, mid: mid / e, hi: hi / e, top: top / e, loudAt: loud, len40: t60, silent: gaps, width: side / (total + side + 1e-12), rms: 10 * Math.log10(total / n + 1e-12) };
}
const pc = (v) => String(Math.round(v * 100)).padStart(3);
const db = (v) => (20 * Math.log10(v + 1e-9)).toFixed(1).padStart(6);

function row(name, file, extra = '') {
  const m = measure(file);
  const flags = [m.bad && 'NAN', m.clipped && `CLIP${m.clipped}`, Math.abs(m.dc) > 0.02 && 'DC', m.silent > 0.5 && 'SILENT'].filter(Boolean).join(' ');
  return (`${name.padEnd(20)} ${m.dur.toFixed(2)}s  -40dB@${m.len40.toFixed(2)}  loudest@${m.loudAt.toFixed(2)}  peak ${db(m.peak)}  rms ${m.rms.toFixed(1)}  laptop ${m.small.toFixed(1)}  centre ${String(Math.round(m.centroid)).padStart(5)}Hz  <150:${pc(m.lo)} <1k:${pc(m.mid)} <5k:${pc(m.hi)} >5k:${pc(m.top)}  ${extra} ${flags}`);
}
async function r128(file) {
  const t = (await ffmpeg('-i', file, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-')).slice(-900);
  const g = (re) => (re.exec(t) ?? [])[1];
  return `I ${g(/I:\s+(-?[\d.]+) LUFS/)}  LRA ${g(/LRA:\s+(-?[\d.]+) LU/)}`;
}

/** Spectrograms side by side, log frequency, in the order printed. */
async function sheet(files, target, w = 300, h = 220, cols = 6) {
  const tag = path.basename(target, '.png');
  const tiles = await Promise.all(files.map(async (f, i) => {
    const t = path.join(out, `.${tag}-${i}.png`);
    await ffmpeg('-i', f, '-lavfi', `aformat=channel_layouts=mono,showspectrumpic=s=${w}x${h}:legend=0:scale=log:fscale=log:start=40:stop=16000:drange=85:color=magma`, t);
    return t;
  }));
  const layout = tiles.map((_, i) => `${(i % cols) * (w + 6)}_${Math.floor(i / cols) * (h + 6)}`).join('|');
  if (tiles.length === 1) fs.copyFileSync(tiles[0], target);
  else await ffmpeg(...tiles.flatMap((t) => ['-i', t]), '-filter_complex', `${tiles.map((_, i) => `[${i}]`).join('')}xstack=inputs=${tiles.length}:layout=${layout}:fill=white`, '-frames:v', '1', target);
  for (const t of tiles) fs.rmSync(t);
  return `sheet ${path.relative(root, target)}, ${cols} a row: ${files.map((f) => path.basename(f, '.wav').replace(/^\w+-/, '')).join(' ')}`;
}

async function sounds(kind) {
  const page = await open();
  const list = await page.evaluate(([k, only]) => window.lab.sounds(k, only), [kind, names]);
  const files = [];
  const lines = list.map(({ n, takes }) => {
    files.push(save(`${kind}-${n}.wav`, takes[0].wav));
    return row(n, files[files.length - 1], `takes ${takes.map((t) => t.lufs.toFixed(1)).join(' ')}`);
  });
  const sheets = [];
  for (let i = 0; i < files.length; i += 24) sheets.push(sheet(files.slice(i, i + 24), path.join(out, `${kind}-${i / 24}.png`)));
  return [...lines, ...(await Promise.all(sheets))];
}

/** One long render: its own page, its own line of numbers, its own spectrogram. */
async function long(name, call, w, h) {
  const page = await open();
  const t = Date.now();
  await page.evaluate(`${call}.then((wav) => fetch('/__save/${name}.wav', { method: 'POST', body: wav }))`);
  const f = path.join(out, `${name}.wav`);
  const spent = Date.now() - t;
  const [loud, pic] = await Promise.all([r128(f), sheet([f], path.join(out, `${name}.png`), w, h, 1)]);
  void pic;
  const line = row(name, f, `${loud}  ${(spent / 1000).toFixed(1)}s to render`);
  return [line];
}

const STATES = ['title', 'lobby', 'fight', 'clutch', 'final', 'results'];
const JOURNEY = [[0, 'title'], [9, 'lobby'], [19, 'fight'], [31, 'clutch'], [40, 'final'], [54, 'results'], [66, 'silence']];
const jobs = [];
if (want('sfx')) jobs.push(() => sounds('sfx'));
if (want('voice')) jobs.push(() => sounds('voice'));
if (want('music')) {
  for (const s of STATES) if (!names || names.includes(s)) jobs.push(() => long(`music-${s}`, `window.lab.music([[0, '${s}']], 30)`, 1200, 300));
  if (!names || names.includes('journey')) jobs.push(() => long('music-journey', `window.lab.music(${JSON.stringify(JOURNEY)}, 72)`, 1800, 400));
}
if (want('scenes')) for (const s of ['brawl', 'brawlDry', 'menu', 'slow']) if (!names || names.includes(s)) jobs.push(() => long(`scene-${s}`, `window.lab.${s}()`, 1600, 400));
if (want('checks')) {
  jobs.push(async () => {
    const page = await open();
    const t = await page.evaluate(() => window.lab.tuning());
    const desk = `desk (sfx in -> out, dB peak): ${await page.evaluate(() => window.lab.desk())}`;
    return [desk, ...Object.entries(t)].map((e) => typeof e === 'string' ? e : (([k, v]) => `tuning ${k}: ${Array.isArray(v) ? v.join(' ') : v}`)(e));
  });
  for (const s of STATES) jobs.push(async () => {
    const page = await open();
    const t = await page.evaluate((s) => window.lab.stems(s), s);
    return [`stems ${s.padEnd(8)} ${Object.entries(t).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('  ')}`];
  });
}
if (want('page')) jobs.push(async () => {
  const page = await open();
  await page.screenshot({ path: path.join(out, 'soundboard.png'), fullPage: true });
  return ['page .shots/audio/soundboard.png'];
});

const t0 = Date.now();
const results = jobs.map(() => null);
let next = 0;
await Promise.all(Array.from({ length: PAGES + 1 }, async () => {
  while (next < jobs.length) {
    const i = next++;
    results[i] = await jobs[i]().catch((e) => [`FAILED: ${e.message.split('\n')[0]}`]);
  }
}));
console.log(results.flat().join('\n'));
console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s`);
await browser.close();
await vite.close();
process.exit(0);
