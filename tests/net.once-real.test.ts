import { it } from 'vitest';
import { makeBot } from '../src/shared/bot/index.ts';
import * as sim from '../src/shared/sim/index.ts';
import { checkOnce, LINKS } from './net.once.ts';

it.each(LINKS)('exactly once, real sim, %s', { timeout: 90_000 }, (_, link) => checkOnce({ sim, makeBot }, link, 12_000));
