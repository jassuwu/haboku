import { expect, it } from 'vitest';
import { fuzz, nasty } from './sim.fuzz.ts';

it('keeps six mashing fighters out of the ink and inside the box', () => {
  const r = fuzz(nasty, [1, 2, 3, 4, 5, 6], 4000);
  expect(r.wrong).toEqual([]);
  expect(r.worst, r.where).toBeLessThan(0.5);
  expect(r.escaped, r.where).toBe(0);
}, 60_000);
