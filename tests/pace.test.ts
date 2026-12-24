import { expect, it } from 'vitest';
import { createPace, type Pace } from '../src/client/app/pace.ts';
import type { Quality } from '../src/client/gfx/api.ts';

/** Plays `seconds` on a device that needs `cost[quality]` ms per picture. */
function play(p: Pace, seconds: number, cost: Record<Quality, number>, o: { quiet?: boolean; from?: Quality } = {}) {
  let q: Quality = o.from ?? 'high';
  const changes: string[] = [];
  for (let t = 0; t < seconds * 1000; ) {
    const ms = cost[q];
    t += ms;
    const next = p.frame(ms, o.quiet ?? true);
    if (next) changes.push(`${next}@${Math.round(t / 1000)}`), (q = next);
  }
  return { q, changes };
}

it('leaves a device that keeps up alone', () => {
  expect(play(createPace(), 120, { high: 16.7, low: 16.7 }).changes).toEqual([]);
  expect(play(createPace(), 120, { high: 8.3, low: 8.3 }).changes).toEqual([]);
});

it('steps down once when that helps, and stays', () => {
  const r = play(createPace(), 300, { high: 34, low: 17 });
  expect(r.q).toBe('low');
  expect(r.changes).toHaveLength(1);
  expect(Number(r.changes[0]!.split('@')[1])).toBeLessThan(8);
});

it('steps back up once when it made no difference, and stays', () => {
  const r = play(createPace(), 600, { high: 33.3, low: 33.3 });
  expect(r.changes.map((c) => c.split('@')[0])).toEqual(['low', 'high']);
});

it('waits for a pause in the fight, unless it is unbearable', () => {
  const p = createPace();
  expect(play(p, 30, { high: 30, low: 17 }, { quiet: false }).changes).toEqual([]);
  expect(p.frame(30, true)).toBe('low');
  expect(play(createPace(), 30, { high: 60, low: 25 }, { quiet: false }).q).toBe('low');
});

it('ignores a slow moment, a hidden tab and loading', () => {
  const p = createPace();
  for (let i = 0; i < 40; i++) {
    expect(play(p, 3, { high: 16.7, low: 16.7 }).changes).toEqual([]);
    expect(play(p, 1.5, { high: 40, low: 40 }).changes).toEqual([]);
    expect(p.frame(30_000, true)).toBeNull();
  }
  const q = createPace();
  for (let i = 0; i < 40; i++) {
    q.rest();
    expect(play(q, 1.4, { high: 60, low: 60 }).changes).toEqual([]);
  }
});

it('starts over when asked', () => {
  const p = createPace();
  play(p, 60, { high: 33, low: 33 });
  p.restart();
  expect(play(p, 60, { high: 34, low: 17 }).q).toBe('low');
});
