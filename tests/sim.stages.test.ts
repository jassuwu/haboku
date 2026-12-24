import { describe, expect, it } from 'vitest';
import { MAX_PLAYERS } from '../src/shared/constants.ts';
import { LEVELS } from '../src/shared/levels/index.ts';
import { addPlayer, createWorld, startMatch, step } from '../src/shared/sim/index.ts';
import { Phase } from '../src/shared/types.ts';
import { arena, depth, masher } from './sim.helpers.ts';

const real = LEVELS.filter((l) => !l.id.startsWith('test'));

describe('the real stages', () => {
  it.each(real.map((l, i) => [l.id, i] as const))('%s holds six mashing fighters', (_id, level) => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 2; seed++) {
      const w = arena(level, MAX_PLAYERS, seed);
      w.phase = Phase.Lobby;
      w.dropIn = 30;
      const m = w.players.map((_, i) => masher(seed * 17 + i));
      for (let t = 0; t < 700; t++) {
        step(w, m.map((f) => f()));
        for (const p of w.players) {
          if (!p.alive) continue;
          if (!Number.isFinite(p.x + p.y + p.vx + p.vy + p.hp)) wrong.push(`NaN at ${t}`);
          const d = depth(w, p, false);
          // Vermilion is solid only to the freshly risen; it may be holding one of them.
          if (d > 0.5 && p.inv <= 0) wrong.push(`${d.toFixed(2)} deep at ${p.x.toFixed(0)},${p.y.toFixed(0)} tick ${t} seed ${seed}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('whole matches of mashing always come to an end', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const w = createWorld({ seed, target: 3 });
      for (let i = 0; i < 2 + seed; i++) addPlayer(w, i);
      const m = w.players.map((_, i) => masher(seed * 50 + i));
      startMatch(w);
      let t = 0;
      while (w.phase !== Phase.MatchEnd && t < 60_000) step(w, m.map((f) => f())), t++;
      expect(w.phase).toBe(Phase.MatchEnd);
      expect(w.players[w.winner]!.wins).toBe(3);
    }
  });
});
