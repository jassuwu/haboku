import { expect, it } from 'vitest';
import { makeBot } from '../src/shared/bot/index.ts';
import * as sim from '../src/shared/sim/index.ts';
import { measure, NETWORKS, show } from './net.accuracy.ts';

// Two people and two bots who mean it. The other half is in net.e2e-match1.
it.each(NETWORKS.slice(2, 4))('real match, %s', { timeout: 120_000 }, async (name, link) => {
  const r = await measure({ sim, makeBot }, link, 25_000, { bots: 2, match: true });
  show('match ' + name, r);
  expect(r.alive).toBeGreaterThan(0.3);
  expect(r.median).toBeLessThan(0.5);
  expect(r.hop).toBeLessThan(Math.max(5, r.max * 0.35));
  expect(r.late).toBeLessThan(link.stall ? 0.08 : 0.02);
});
