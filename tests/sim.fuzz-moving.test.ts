import { expect, it } from 'vitest';
import { fuzz, nasty } from './sim.fuzz.ts';
import type { Line } from './sim.helpers.ts';

it('holds up when the ink moves too', () => {
  const lines: Line[] = nasty.map((l, i) =>
    i === 3 || i === 7
      ? { ...l, motion: { type: 'slide', dx: 80, dy: 60, period: 260, phase: 0 } }
      : i === 5
        ? { ...l, motion: { type: 'spin', cx: 1220, cy: 650, period: 500, phase: 0 } }
        : l,
  );
  const r = fuzz(lines, [1, 2, 3, 4], 4000);
  expect(r.wrong).toEqual([]);
  expect(r.worst, r.where).toBeLessThan(0.5);
}, 60_000);
