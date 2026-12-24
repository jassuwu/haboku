/**
 * Draws one bot round as a picture: every body's path, thick where it was tumbling, with hits and deaths.
 *   bun dev/sim-plot.ts <level id> <players> <seed> [out.png]
 */
import { chromium } from 'playwright';
import { makeBot } from '../src/shared/bot/index.ts';
import { LEVELS, levelIndex } from '../src/shared/levels/index.ts';
import { addPlayer, createWorld, startMatch, step } from '../src/shared/sim/index.ts';
import { placeAll, setStage } from '../src/shared/sim/world.ts';
import { Ev, HitKind, Phase, type SimEvent } from '../src/shared/types.ts';
import { PIGMENTS } from '../src/shared/identity.ts';

const [id = 'yama', n = '4', seed = '1', file = `.shots/sim/${id}-${n}-${seed}.png`] = process.argv.slice(2);
const w = createWorld({ seed: Number(seed) });
for (let i = 0; i < Number(n); i++) addPlayer(w, i);
startMatch(w);
setStage(w, levelIndex(id));
placeAll(w);
const bots = w.players.slice(0, Number(n)).map((p) => makeBot(p.slot, 1, Number(seed) * 31 + p.slot));
const names = Object.fromEntries(Object.entries(HitKind).map(([k, v]) => [v, k]));
const color = (s: number) => '#' + PIGMENTS[s]!.hex.toString(16).padStart(6, '0');
const out: string[] = [];
for (const s of LEVELS[w.level]!.strokes)
  for (let i = 0; i + 5 < s.pts.length; i += 3)
    out.push(`<line x1="${s.pts[i]}" y1="${s.pts[i + 1]}" x2="${s.pts[i + 3]}" y2="${s.pts[i + 4]}" stroke="#bbb" stroke-linecap="round" stroke-width="${s.pts[i + 2]! + s.pts[i + 5]!}"/>`);
const last = w.players.map((p) => [p.x, p.y]);
const was = w.players.map(() => 0);
while (w.phase !== Phase.RoundEnd) {
  const ev: SimEvent[] = [];
  step(w, bots.map((b) => b.think(w)), ev);
  for (const p of w.players) {
    if (p.alive && was[p.slot]) out.push(`<line x1="${last[p.slot]![0]}" y1="${last[p.slot]![1]}" x2="${p.x}" y2="${p.y}" stroke="${color(p.slot)}" stroke-width="${p.tumble > 0 ? 7 : p.stun > 0 ? 4 : 1.2}" stroke-linecap="round"/>`);
    last[p.slot] = [p.x, p.y];
    was[p.slot] = p.alive;
  }
  for (const e of ev) {
    if (e.t === Ev.Hit && e.v > 4) out.push(`<circle cx="${e.x}" cy="${e.y}" r="${5 + e.v / 6}" fill="none" stroke="#000" stroke-width="2"/>`);
    if (e.t === Ev.Death) out.push(`<text x="${Math.min(1800, Math.max(20, e.x))}" y="${Math.min(1060, e.y)}" font-size="30" font-weight="bold" fill="${color(e.b)}">✕ ${names[e.k]} ${(w.levelT / 60).toFixed(1)}s</text>`);
  }
}
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 675 } });
await p.setContent(`<body style="margin:0;background:#f6efe0"><svg viewBox="-100 -200 2120 1350" width="1200" height="675">${out.join('')}</svg>`);
await p.screenshot({ path: file });
await b.close();
console.log(file, (w.levelT / 60).toFixed(1) + 's');
