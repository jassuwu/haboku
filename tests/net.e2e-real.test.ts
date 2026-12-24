import { describe, expect, it } from 'vitest';
import { makeBot } from '../src/shared/bot/index.ts';
import * as sim from '../src/shared/sim/index.ts';
import { measure, NETWORKS, show } from './net.accuracy.ts';

describe('prediction, real sim', { timeout: 120_000 }, () => {
  it.each(NETWORKS)('two people roaming, %s', async (name, link) => {
    const r = await measure({ sim, makeBot }, link, 10_000);
    show(name, r);
    expect(r.median).toBeLessThan(0.05);
    expect(r.late).toBeLessThan(link.stall ? 0.08 : 0.02);
  });
});
