/**
 * Plays the real game in headless Chromium and takes pictures.
 *   bun scripts/play.ts <scenario> [--url http://localhost:5173] [--out .shots/app]
 * Scenarios: title, practice, rooms, phone
 */
import { chromium, type Page } from 'playwright';
import { mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const scenario = args[0] ?? 'title';
const opt = (k: string, d: string) => (args.includes('--' + k) ? args[args.indexOf('--' + k) + 1]! : d);
const url = opt('url', 'http://localhost:5173');
const out = opt('out', '.shots/app');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const problems: string[] = [];
async function open(w: number, h: number, path = '/', extra = {}): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...extra });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push('pageerror ' + (e.stack ?? e.message).slice(0, 600)));
  p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(m.type() + ' ' + m.text().slice(0, 300)));
  await p.goto(url + path, { waitUntil: 'load' });
  return p;
}
const shot = (p: Page, n: string) => p.screenshot({ path: `${out}/${n}.png` });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Frames per second as the page itself experiences them. */
const fps = (p: Page) =>
  p.evaluate(
    () =>
      new Promise<string>((res) => {
        const t: number[] = [];
        let l = performance.now();
        const f = (n: number) => {
          t.push(n - l);
          l = n;
          if (t.length < 180) requestAnimationFrame(f);
          else {
            t.sort((a, b) => a - b);
            res(`median ${t[90]!.toFixed(1)}ms p95 ${t[171]!.toFixed(1)}ms max ${t[179]!.toFixed(1)}ms`);
          }
        };
        requestAnimationFrame(f);
      }),
  );
const act = (p: Page, js: string) => p.evaluate(js);
/** Polled from outside: the page's own security policy forbids evaluating strings in there. */
async function until(p: Page, js: string, ms = 15000) {
  const end = Date.now() + ms;
  while (!(await act(p, js))) {
    if (Date.now() > end) throw new Error('never happened: ' + js);
    await wait(30);
  }
}
/** A clumsy human: mashes real keys and moves the mouse. */
async function mash(p: Page, ms: number, seed = 1) {
  const end = Date.now() + ms;
  const keys = ['a', 'd', 'w', 'Space', 'd', 'a', 's', 'e'];
  let i = seed;
  while (Date.now() < end) {
    const k = keys[(i * 7 + seed) % keys.length]!;
    await p.keyboard.down(k);
    await p.mouse.move(300 + ((i * 197) % 900), 200 + ((i * 131) % 500));
    if (i % 2) await p.mouse.down();
    await wait(90 + ((i * 53) % 160));
    await p.mouse.up();
    await p.keyboard.up(k);
    i++;
  }
}

if (scenario === 'title') {
  const p = await open(1440, 900);
  await wait(900);
  await shot(p, 'title-0');
  await wait(3500);
  await shot(p, 'title-1');
  await wait(4000);
  await shot(p, 'title-2');
  console.log('fps', await fps(p));
} else if (scenario === 'practice') {
  const p = await open(1600, 900);
  await wait(800);
  await act(p, `haboku.actions.practice(haboku.ui.profile, ${opt('bots', '3')}, ${opt('skill', '1')}, ${opt('target', '5')})`);
  const n = Number(opt('n', '16'));
  const every = Number(opt('every', '1400'));
  for (let i = 0; i < n; i++) {
    if (args.includes('--mash')) await mash(p, every, i);
    else await wait(every);
    await shot(p, `practice-${String(i).padStart(2, '0')}`);
  }
  console.log('fps', await fps(p));
} else if (scenario === 'rooms') {
  const a = await open(1280, 720);
  await wait(500);
  await act(a, `haboku.actions.create({ name: 'Aki', seal: 0 })`);
  await until(a, 'haboku.session.kind === "online"');
  const code = (await act(a, 'haboku.session.room.code')) as string;
  console.log('room', code);
  const b = await open(1280, 720, '/r/' + code);
  await wait(700);
  await shot(b, 'rooms-link');
  await act(b, `haboku.actions.join({ name: 'Ren', seal: 2 }, '${code}')`);
  await until(b, 'haboku.session.kind === "online"');
  await wait(1500);
  await act(a, 'haboku.actions.addBot(1)');
  await Promise.all([mash(a, 2500, 1), mash(b, 2500, 4)]);
  await shot(a, 'rooms-lobby-a');
  await shot(b, 'rooms-lobby-b');
  await act(a, 'haboku.actions.start()');
  for (let i = 0; i < 8; i++) {
    await Promise.all([mash(a, 1500, i), mash(b, 1500, i + 3)]);
    await shot(a, `rooms-${i}-a`);
    await shot(b, `rooms-${i}-b`);
  }
  const st = (p: Page) => act(p, 'JSON.stringify({ s: haboku.session.stats, ph: haboku.session.view.phase, r: haboku.session.view.round, lv: haboku.session.view.level, pl: haboku.session.view.players.filter(p=>p.active).map(p=>[p.slot,p.alive,Math.round(p.x),Math.round(p.y),p.hp]) })');
  console.log('A', await st(a));
  console.log('B', await st(b));
} else if (scenario === 'video') {
  // Watch it move: one webm of bots (and an idle you) in a practice match.
  const p = await open(1280, 720, '/', { recordVideo: { dir: out, size: { width: 1280, height: 720 } } });
  await act(p, `haboku.actions.practice(haboku.ui.profile, ${opt('bots', '4')}, ${opt('skill', '2')}, 3)`);
  await wait(Number(opt('ms', '30000')));
  await p.close();
  console.log(await p.video()!.path());
} else if (scenario === 'phone') {
  const p = await open(844, 390, '/', { hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
  await wait(1500);
  await shot(p, 'phone-title');
  await act(p, 'haboku.actions.practice(haboku.ui.profile, 2, 0)');
  await wait(4500);
  await shot(p, 'phone-fight');
  console.log('fps', await fps(p));
}
console.log(problems.length ? 'PROBLEMS\n' + [...new Set(problems)].slice(0, 20).join('\n') : 'no console problems');
await browser.close();
