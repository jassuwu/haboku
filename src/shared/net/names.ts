import { SEALS } from '../identity.ts';
import type { Profile } from '../types.ts';

export const NAME_MAX = 14;

/** Control characters, bidi overrides, zero-widths and other things that break a layout or hide text. */
const JUNK = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu;
/** Stacked combining marks (zalgo). Two are enough for any real script. */
const ZALGO = /(\p{M}{2})\p{M}+/gu;

export function cleanProfile(raw: unknown): Profile {
  const o = (raw ?? {}) as Record<string, unknown>;
  let name = typeof o.name === 'string' ? o.name.slice(0, 200) : '';
  name = name.normalize('NFC').replace(JUNK, '').replace(ZALGO, '$1').replace(/\s+/g, ' ').trim();
  name = [...name].slice(0, NAME_MAX).join('').trim();
  const seal = Number.isInteger(o.seal) && (o.seal as number) >= 0 && (o.seal as number) < SEALS.length ? (o.seal as number) : 0;
  return { name: name || 'Nobody', seal };
}

/** Words from the ink painter's bench. */
const BOTS = ['Sumi', 'Nijimi', 'Kasure', 'Hakuhi', 'Suzuri', 'Washi', 'Bokuju', 'Enso', 'Tarashi', 'Hanko', 'Kuro', 'Shimi'];

export function botProfile(random: () => number, taken: readonly Profile[]): Profile {
  const free = BOTS.filter((n) => !taken.some((t) => t.name === n));
  const pool = free.length ? free : BOTS;
  const name = pool[Math.floor(random() * pool.length)]!;
  let seal = Math.floor(random() * SEALS.length);
  for (let i = 0; i < SEALS.length && taken.some((t) => t.seal === seal); i++) seal = (seal + 1) % SEALS.length;
  return { name, seal };
}
