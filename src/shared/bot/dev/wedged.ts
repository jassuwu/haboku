/** Repro: a fighter caught between two painted strokes hangs in the air until the ink dries. bun wedged.ts */
import { addPlayer, createWorld, step } from '../../sim/index.ts';
import { levelIndex } from '../../levels/index.ts';
import { BODY_R } from '../../constants.ts';
import { PAINT } from '../../sim/tuning.ts';
// Two upright dabs, each overlapping the body by `o` (< 4, so neither counts as "painted over").
for (const o of [0.5, 1, 2, 3, 3.9]) for (const [name, btn] of [['nothing', 0], ['jump taps', -4], ['left', 1], ['down', 8]] as const) {
  const w = createWorld({ seed: 1, level: levelIndex('ichi') });
  addPlayer(w, 0);
  const p = w.players[0];
  p.x = 960; p.y = 300; p.vx = p.vy = 0; p.onGround = 0; p.inv = 0;
  const d = BODY_R + PAINT.r - o;
  for (const s of [-1, 1]) w.paint.push({ id: w.nextId++, owner: 1, x1: 960 + s * d, y1: 200, x2: 960 + s * d, y2: 420, r: PAINT.r, life: PAINT.life });
  let t = 0;
  for (; t < 600 && Math.abs(p.y - 300) < 60 && Math.abs(p.x - 960) < 60; t++) step(w, [{ buttons: btn === -4 ? (t % 20 < 10 ? 4 : 0) : btn, aim: 0 }]);
  console.log(`overlap ${o} ${name}: ${t >= 600 ? 'never got out' : 'out after ' + t + ' ticks'}`);
}
