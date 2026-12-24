import { it } from 'vitest';
import { fakeBot, fakeSim } from './net.fake.ts';
import { checkOnce, LINKS } from './net.once.ts';

it.each(LINKS)('exactly once, tiny sim, %s', { timeout: 60_000 }, (_, link) => checkOnce({ sim: fakeSim, makeBot: fakeBot }, link, 40_000));
