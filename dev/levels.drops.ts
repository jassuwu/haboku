import { LEVELS } from '../src/shared/levels/index.ts';
import { addPlayer, createWorld, step } from '../src/shared/sim/index.ts';
import { placePlayer } from '../src/shared/sim/world.ts';
let N = 0, F = 0; const where: string[] = [];
LEVELS.forEach((l, i) => {
  let n = 0, f = 0;
  l.strokes.forEach((s, si) => {
    if (s.mat !== 1 || s.motion?.type === 'spin') return;
    for (let k = 6; k + 8 < s.pts.length; k += 3) {
      if (Math.abs(s.pts[k + 4]! - s.pts[k + 1]!) > 0.5 * Math.abs(s.pts[k + 3]! - s.pts[k]!)) continue;
      for (const q of [0, 0.25, 0.5, 0.75]) {
        const x = s.pts[k]! + (s.pts[k + 3]! - s.pts[k]!) * q, y = s.pts[k + 1]! + (s.pts[k + 4]! - s.pts[k + 1]!) * q;
        const w = createWorld({ seed: 1, level: i }); addPlayer(w, 0); const p = w.players[0]!;
        placePlayer(w, p, x, y - 34); w.dropIn = 999; p.vy = 0;
        for (let t = 0; t < 14; t++) step(w, [{ buttons: 0, aim: 0 }]);
        if (!p.onGround || p.groundStroke !== si) continue;
        n++;
        let left = false;
        for (let t = 0; t < 8; t++) { step(w, [{ buttons: t < 5 ? 8 : 0, aim: 0 }]); if (!p.onGround) left = true; }
        if (!left || p.groundStroke === si) { f++; }
      }
    }
  });
  if (n) where.push(`${l.id} ${f}/${n}`); N += n; F += f;
});
console.log(`${F}/${N} taps failed`, where.join(', '));
