// The stage inside the real game: starts a practice match with bots and photographs it at a few moments.
import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--mute-audio'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = new Map();
p.on('pageerror', (e) => errors.set(e.message, (errors.get(e.message) ?? 0) + 1));
p.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 300)));
await p.goto('http://localhost:5203/');
await p.waitForTimeout(3000);
await p.screenshot({ path: '.shots/stage/app-0.png' });
await p.evaluate(() => window.haboku.actions.practice(window.haboku.ui.profile, 3, 1));
const shots = [];
let n = 1;
const seen = new Set();
const t0 = Date.now();
while (n < 7 && Date.now() - t0 < 32000) {
  const w = await p.evaluate(() => { const v = window.haboku.session.view; return { phase: v.phase, t: v.phaseT, round: v.round }; });
  const mark = w.phase === 1 ? (w.t > 45 && w.t < 80 ? 'intro' : '') : w.phase === 2 && w.t > 300 ? 'fight' : w.phase === 3 && w.t > 60 ? 'end' : '';
  const key = `${w.round}-${mark}`;
  if (mark && !seen.has(key)) {
    seen.add(key);
    await p.screenshot({ path: `.shots/stage/app-${n}.png` });
    shots.push(`${n}:${key}@${Math.round(w.t)}`);
    n++;
  }
  await p.waitForTimeout(60);
}
console.log(shots.join(' '), 'phase', JSON.stringify(await p.evaluate(() => ({ phase: window.haboku.session.view.phase, round: window.haboku.session.view.round }))));
console.log('page errors', [...errors]);
await b.close();
