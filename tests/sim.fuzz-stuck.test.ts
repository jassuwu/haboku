import { expect, it } from 'vitest';
import { Btn, Phase } from '../src/shared/types.ts';
import { nasty } from './sim.fuzz.ts';
import { arena, makeLevel, masher, put, run } from './sim.helpers.ts';

it('never leaves a fighter stuck: every reachable pocket can be left by jumping', () => {
  const lvl = makeLevel(nasty);
  for (let seed = 1; seed <= 6; seed++) {
    const w = arena(lvl, 1, seed);
    w.phase = Phase.Lobby;
    const p = put(w.players[0]!, 830, 400);
    const m = masher(seed, 15);
    for (let k = 0; k < 60; k++) {
      run(w, 60, () => [m()]);
      run(w, 40);
      const { x, y } = p;
      let far = 0;
      for (const dir of [Btn.Right, Btn.Left]) run(w, 30, (t) => [{ buttons: dir | (t % 12 < 8 ? Btn.Jump : 0), aim: 0 }], () => (far = Math.max(far, Math.hypot(p.x - x, p.y - y))));
      expect(far, `stuck at ${x.toFixed(0)},${y.toFixed(0)}`).toBeGreaterThan(45);
    }
  }
}, 60_000);
