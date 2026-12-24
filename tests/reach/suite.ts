import { describe, expect, it } from 'vitest';
import { explore } from '../../dev/reach.ts';
import { LEVELS } from '../../src/shared/levels/index.ts';

/** Floors sealed inside an outline on purpose: you only get there through a hole somebody blew. */
const SEALED: Record<string, number[]> = { boko: [4], totsu: [4] };

/** Every platform can be reached from the spawns, there is a way off the stage from everywhere, and a way back from every pit. */
export function reachSuite(shard: number, of: number): void {
  describe(`reach ${shard + 1}/${of}`, () => {
    it.each(LEVELS.map((l, i) => [`${l.kanji} ${l.id}`, i] as const).filter(([, i]) => i % of === shard))('%s', (_, i) => {
      const l = LEVELS[i]!;
      const r = explore(i);
      expect(r.ground.length).toBeGreaterThan(0);
      const missed = new Set(r.missed);
      l.strokes.forEach((s, si) => {
        if (SEALED[l.id]?.includes(si)) return;
        let run = 0;
        for (let c = s.chunk0; c < s.chunk0 + s.pts.length / 3 - 1; c++) {
          run = missed.has(c) ? run + 1 : 0;
          // One or two in a row is a crook next to another stroke. Three is a place nobody can stand.
          expect(run, `stroke ${si} near ${s.pts[(c - s.chunk0) * 3]},${s.pts[(c - s.chunk0) * 3 + 1]}`).toBeLessThan(3);
        }
      });
      expect(r.safe, 'no way off the stage from these chunks').toEqual([]);

      // Wherever you end up, you can fight your way back up. Ground that spins is not a place.
      const pits = new Set(r.pits);
      l.strokes.forEach((s, si) => {
        if (s.motion?.type === 'spin' || SEALED[l.id]?.includes(si)) return;
        let run = 0;
        for (let c = s.chunk0; c < s.chunk0 + s.pts.length / 3 - 1; c++) {
          run = pits.has(c) ? run + 1 : 0;
          expect(run, `pit: no way back from stroke ${si} near ${s.pts[(c - s.chunk0) * 3]},${s.pts[(c - s.chunk0) * 3 + 1]}`).toBeLessThan(3);
        }
      });
    }, 60_000);
  });
}
