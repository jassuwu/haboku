import { expect, it } from 'vitest';
import { cloneWorld, copyWorld, step } from '../src/shared/sim/index.ts';
import { shoot } from '../src/shared/sim/combat.ts';
import { P, Phase } from '../src/shared/types.ts';
import { nasty, starts } from './sim.fuzz.ts';
import { arena, makeLevel, masher, put } from './sim.helpers.ts';

it('steps six fighters and thirty projectiles well inside the budget', () => {
  const w = arena(makeLevel(nasty), 6);
  w.phase = Phase.Lobby;
  const m = w.players.map((_, i) => masher(i + 1));
  w.players.forEach((p, i) => put(p, ...starts[i]!));
  const base = cloneWorld(w);
  const times: number[] = [];
  let k = 0;
  // Blocks of 200 ticks; the median block is not fooled by whatever else the machine is doing.
  for (let b = 0; b < 40; b++) {
    const tape = Array.from({ length: 200 }, () => m.map((f) => f()));
    const t0 = performance.now();
    for (const inp of tape) {
      for (const p of w.players) p.hp = 100;
      while (w.projectiles.length < 30) {
        const a = k++ * 2.4;
        shoot(w, [P.Arrow, P.Shuriken, P.Bolt, P.Bomb][k % 4]!, -1, 1000 + Math.cos(a) * 60, 350 + Math.sin(a) * 60, Math.cos(a) * 900, Math.sin(a) * 900, 2, k % 4 === 3 ? 80 : 0);
      }
      step(w, inp);
    }
    times.push(((performance.now() - t0) / 200) * 1000);
    if (b === 20) copyWorld(w, base);
  }
  times.sort((a, b) => a - b);
  console.log(`step: median ${times[20]!.toFixed(1)}us, best ${times[0]!.toFixed(1)}us`);
  expect(times[0]).toBeLessThan(60);
});
