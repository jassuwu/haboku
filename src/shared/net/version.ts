/**
 * A fingerprint of the rules. Client and server each compute it from their own copy of the
 * game, so a tab left open across a deploy is caught even when nobody remembered to bump
 * PROTOCOL: predicting with old numbers would feel broken in a way nobody could explain.
 */
import { MAX_PLAYERS, SNAPSHOT_EVERY, TICK_RATE } from '../constants.ts';
import { LEVELS } from '../levels/index.ts';
import * as tuning from '../sim/tuning.ts';
import { WEAPONS } from '../weapons.ts';
import { PROTOCOL } from './protocol.ts';

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** Rounded, because the last bits of a computed constant may differ between JS engines. */
const plain = (x: unknown): string => JSON.stringify(x, (_, v: unknown) => (typeof v === 'number' ? Number(v.toPrecision(6)) : v)) ?? '';

export const BUILD = fnv(
  plain([
    PROTOCOL,
    TICK_RATE,
    SNAPSHOT_EVERY,
    MAX_PLAYERS,
    WEAPONS.map((w) => [w.id, w.ammo, w.weight]),
    LEVELS.map((l) => [l.id, l.pool, l.gravity, l.chunkCount, l.strokes.length]),
    Object.entries(tuning).sort(([a], [b]) => (a < b ? -1 : 1)),
  ]),
);
