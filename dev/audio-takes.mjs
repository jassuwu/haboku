// Measures recorded takes, so that bad ones can be found without listening, and draws them next to the synth.
//   node dev/audio-takes.mjs sfx/punch,sfx/kick [folder with synth WAVs named sfx-punch.wav]
// Columns: game (loudness the engine gets it to, -20 is on target), small (what is left of that on a laptop or phone,
// which plays next to nothing below 300 Hz), late (ms from where the engine starts it to the hit), seconds, onset and time of the peak (ms), peak (dBFS), loudest 200 ms, crest, floor under the peak (dB),
// events (separate hits), centre of the spectrum (Hz), energy share per band (%), tonal (share of loud frames that
// are one steady pitch), pitch (Hz), left/right correlation.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { prepare, loudness } from '../src/client/audio/loudness.ts';

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, '..');
const audio = path.join(root, 'public/audio');
const [only = '', synth] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(path.join(audio, 'manifest.json'), 'utf8'));
const R = 44100;
const N = 2048;
const HOP = 441;

const takes = [];
for (const kind of ['sfx', 'voice']) {
  const dir = path.join(audio, kind);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).sort()) {
    const m = f.match(/^(.+)\.(\d+)\.mp3$/);
    if (m && (!only || only.split(',').some((o) => o === kind || o === `${kind}/${m[1]}`))) takes.push({ id: `${kind}/${m[1]}`, label: `${m[1]}.${m[2]}`, file: path.join(dir, f) });
  }
}
if (synth) {
  for (const id of new Set(takes.map((t) => t.id))) {
    const file = path.join(synth, `${id.replace('/', '-')}.wav`);
    if (fs.existsSync(file)) takes.push({ id, label: `${id.split('/')[1]} synth`, file });
  }
  takes.sort((a, b) => a.id.localeCompare(b.id));
}

const cos = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N));
const sin = Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / N));
const hann = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
function spectrum(x, at) {
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let i = 0, j = 0; i < N; i++) {
    re[j] = (x[at + i] ?? 0) * hann[i];
    let b = N >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
  }
  for (let len = 2; len <= N; len <<= 1) {
    const step = N / len;
    for (let s = 0; s < N; s += len)
      for (let k = 0; k < len / 2; k++) {
        const a = s + k;
        const b = a + len / 2;
        const tr = re[b] * cos[k * step] - im[b] * sin[k * step];
        const ti = re[b] * sin[k * step] + im[b] * cos[k * step];
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
  }
  return Float64Array.from({ length: N / 2 }, (_, i) => re[i] ** 2 + im[i] ** 2);
}

/** Strongest repetition between 70 and 1400 Hz: [strength 0..1, Hz]. */
function pitch(x, at) {
  const n = 1400;
  let best = 0;
  let lag = 0;
  let fell = false;
  let e0 = 0;
  for (let i = 0; i < n; i++) e0 += (x[at + i] ?? 0) ** 2;
  for (let l = 31; l < 630; l++) {
    let s = 0;
    let e = 0;
    for (let i = 0; i < n; i++) {
      const b = x[at + i + l] ?? 0;
      s += (x[at + i] ?? 0) * b;
      e += b * b;
    }
    const v = s / Math.sqrt(e0 * e + 1e-12);
    // Low rumble resembles itself at any short lag: a period only counts after the curve has dropped once.
    if (v < 0.5) fell = true;
    if (fell && v > best + 0.02) [best, lag] = [v, l];
  }
  return [best, lag ? R / lag : 0];
}

const db = (v) => 10 * Math.log10(v + 1e-12);
async function measure(t) {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', t.file, '-f', 'f32le', '-ac', '2', '-ar', String(R), '-'], { encoding: 'buffer', maxBuffer: 1e9 });
  const raw = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~7)));
  const n = raw.length / 2;
  const x = new Float32Array(n);
  let [peak, at, ll, rr, lr] = [0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const [l, r] = [raw[2 * i], raw[2 * i + 1]];
    x[i] = (l + r) / 2;
    const p = Math.max(Math.abs(l), Math.abs(r));
    if (p > peak) [peak, at] = [p, i];
    ll += l * l;
    rr += r * r;
    lr += l * r;
  }
  const env = [];
  for (let i = 0; i + HOP <= n; i += HOP) {
    let e = 0;
    for (let k = 0; k < HOP; k++) e += x[i + k] ** 2;
    env.push(db(e / HOP));
  }
  const top = Math.max(...env);
  const onset = env.findIndex((e) => e > top - 30);
  const sorted = [...env].sort((a, b) => a - b);
  // A hit is a rise of 10 dB above the lowest point since the last one, reaching within 14 dB of the top.
  let hits = 0;
  let low = -200;
  let high = -200;
  let rising = true;
  for (const e of env) {
    if (rising) {
      high = Math.max(high, e);
      if (e < high - 10) {
        if (high > top - 14) hits++;
        [rising, low] = [false, e];
      }
    } else {
      low = Math.min(low, e);
      if (e > low + 10 && e > top - 14) [rising, high] = [true, e];
    }
  }
  if (rising && high > top - 14) hits++;
  let loud = 0;
  for (let i = 0; i < env.length; i++) loud = Math.max(loud, env.slice(i, i + 20).reduce((s, e) => s + 10 ** (e / 10), 0) / 20);
  const sum = new Float64Array(N / 2);
  let [frames, tonal] = [0, 0];
  const pitches = [];
  for (let i = 0; i < env.length; i++) {
    if (env[i] < top - 25) continue;
    const s = spectrum(x, Math.max(0, i * HOP - N / 4));
    for (let k = 0; k < s.length; k++) sum[k] += s[k];
    if (i % 2) continue;
    frames++;
    const [v, hz] = pitch(x, i * HOP);
    if (v > 0.8) {
      tonal++;
      pitches.push(hz);
    }
  }
  const sides = [0, 1].map((c) => Float32Array.from({ length: n }, (_, i) => raw[2 * i + c]));
  const buffer = { sampleRate: R, length: n, duration: n / R, numberOfChannels: 2, getChannelData: (c) => sides[c] };
  const ready = prepare(buffer, undefined, manifest.sfx[t.id.slice(4)]?.lead);
  const thin = { ...buffer, getChannelData: (c) => cut[c] };
  const cut = sides.map((d) => {
    const a = Math.exp((-2 * Math.PI * 300) / R);
    const y = Float32Array.from(d);
    for (let pass = 0; pass < 2; pass++) for (let i = 0, px = 0, py = 0; i < n; i++) [px, y[i]] = [y[i], (py = a * (py + y[i] - px))];
    return y;
  });
  const total = sum.reduce((a, b) => a + b, 0) || 1;
  const hz = (k) => (k * R) / N;
  const band = (a, b) => Math.round((100 * sum.reduce((s, v, k) => (hz(k) >= a && hz(k) < b ? s + v : s), 0)) / total);
  return {
    take: t.label,
    game: (loudness(buffer) + 20 * Math.log10(ready.gain)).toFixed(0),
    small: (loudness(thin) + 20 * Math.log10(ready.gain)).toFixed(0),
    late: Math.max(0, Math.round((env.findIndex((e) => e > top - 12) * HOP / R - ready.at) * 1000)),
    secs: (n / R).toFixed(2),
    onset: Math.max(0, onset) * 10,
    peakAt: Math.round((at / R) * 1000),
    peak: (20 * Math.log10(peak + 1e-9)).toFixed(1),
    loud: db(loud).toFixed(1),
    crest: (20 * Math.log10(peak + 1e-9) - db(loud)).toFixed(0),
    floor: (sorted[Math.floor(sorted.length * 0.08)] - top).toFixed(0),
    hits,
    centre: Math.round(sum.reduce((s, v, k) => s + v * hz(k), 0) / total),
    '<150': band(0, 150),
    '-600': band(150, 600),
    '-2k5': band(600, 2500),
    '-8k': band(2500, 8000),
    '>8k': band(8000, 22050),
    tonal: `${Math.round((100 * tonal) / (frames || 1))}%`,
    pitch: pitches.length ? Math.round(pitches.sort((a, b) => a - b)[pitches.length >> 1]) : '',
    lr: (lr / Math.sqrt(ll * rr + 1e-12)).toFixed(2),
  };
}

async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  }));
  return out;
}

const rows = await pool(takes, 5, measure);
if (!rows.length) {
  console.log('no takes');
  process.exit();
}
const cols = Object.keys(rows[0]);
const w = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c]).length)));
console.log(cols.map((c, i) => c.padStart(w[i])).join(' '));
rows.forEach((r) => console.log(cols.map((c, i) => String(r[c]).padStart(w[i])).join(' ')));

// Waveform over spectrogram for every take, in reading order (same order as the table).
const tmp = fs.mkdtempSync(path.join(root, '.shots/takes-'));
const tiles = await pool(takes, 5, async (t) => {
  const f = path.join(tmp, `${takes.indexOf(t)}.png`);
  await run('ffmpeg', ['-v', 'error', '-y', '-i', t.file, '-filter_complex',
    'aformat=channel_layouts=mono,asplit[a][b];[a]showwavespic=s=300x70:colors=0x222222:scale=lin,drawbox=c=white@0:t=fill[w0];color=white:s=300x70[bg];[bg][w0]overlay=shortest=1[w];' +
    '[b]showspectrumpic=s=300x170:legend=0:scale=log:fscale=log:start=40:stop=16000:drange=80:color=magma[s];[w][s]vstack', '-frames:v', '1', f]);
  return f;
});
const per = 5;
const sheet = path.join(root, '.shots/audio/takes.png');
while (tiles.length % per) tiles.push(tiles.at(-1));
if (tiles.length > 1)
  await run('ffmpeg', ['-v', 'error', '-y', ...tiles.flatMap((t) => ['-i', t]), '-filter_complex',
    `${tiles.map((_, i) => `[${i}]`).join('')}xstack=inputs=${tiles.length}:layout=${tiles.map((_, i) => `${(i % per) * 306}_${Math.floor(i / per) * 246}`).join('|')}:fill=white`, '-frames:v', '1', sheet]);
fs.rmSync(tmp, { recursive: true });
console.log(`\n${sheet}: ${per} per row, table order`);
