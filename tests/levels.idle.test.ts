import { describe, expect, it } from 'vitest';
import { GRACE, idle } from '../dev/levels.idle.ts';
import { LEVELS } from '../src/shared/levels/index.ts';

/** Real rounds, spawns picked by the sim, nobody touches a key: everyone gets six seconds to find the controls. */
describe('idle players', () => {
  const normal = LEVELS.map((l, i) => [`${l.kanji} ${l.id}`, i] as const).filter(([, i]) => LEVELS[i]!.pool === 'normal');
  it.each(normal)('%s: nobody dies in the first six seconds', (_, i) => {
    for (const n of [2, 3, 6]) expect(idle(i, n, 6, GRACE), `${n} players`).toEqual([]);
  }, 30_000);
});
