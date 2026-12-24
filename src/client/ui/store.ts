/** What this browser remembers: who you are and how you like it. */
import { SEALS } from '../../shared/identity.ts';
import type { Profile } from '../../shared/types.ts';
import type { Settings } from './api.ts';

export const NAME_MAX = 14;

const NAMES = [
  'Angry Radish', 'Damp Samurai', 'Lord Noodle', 'Loose Sandal', 'Quiet Teapot', 'Inky Tanuki', 'Old Umbrella', 'Rude Heron',
  'Lost Ronin', 'Blunt Katana', 'Paper Tiger', 'Moon Thief', 'Salty Plum', 'Drunk Crane', 'Slow Arrow', 'Wet Matches',
  'Soup Monk', 'Bamboo Bill', 'Brave Turnip', 'Tiny Shogun', 'Sir Splash', 'Last Pickle', 'Cold Dango', 'Left Sleeve',
  'Bad Haiku', 'Bent Spear', 'Grumpy Koi', 'Rice Bandit', 'Third Ninja', 'Smudge', 'Uncle Octopus', 'Nine Tails',
];

export const calmByDefault = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isTouch = (): boolean => matchMedia('(pointer: coarse)').matches;

export function randomName(not = ''): string {
  let n = not;
  while (n === not) n = NAMES[Math.floor(Math.random() * NAMES.length)]!;
  return n;
}

/** Trimmed, single-spaced, no control characters, never longer than the name field. */
export const cleanName = (s: string): string => [...s.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, NAME_MAX).join('');

function read<T>(key: string): Partial<T> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return v && typeof v === 'object' ? (v as Partial<T>) : {};
  } catch {
    return {};
  }
}
function write(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* Private mode: the session still works, it just forgets. */
  }
}

export interface Store {
  profile: Profile;
  options: Settings;
  /** Pickups so far of each weapon that has to be held down, by weapon id. */
  held: Record<number, number>;
  saveProfile(): void;
  saveOptions(): void;
  saveHeld(): void;
}

export function openStore(): Store {
  const p = read<Profile>('haboku.profile');
  const o = read<Settings>('haboku.settings');
  const unit = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : d);
  const store: Store = {
    profile: {
      name: cleanName(typeof p.name === 'string' ? p.name : '') || randomName(),
      seal: Number.isInteger(p.seal) && SEALS[p.seal!] ? p.seal! : Math.floor(Math.random() * SEALS.length),
    },
    options: {
      master: unit(o.master, 0.8),
      music: unit(o.music, 0.7),
      sfx: unit(o.sfx, 1),
      voice: unit(o.voice, 0.9),
      shake: unit(o.shake, calmByDefault() ? 0.3 : 1),
      calmFlashes: typeof o.calmFlashes === 'boolean' ? o.calmFlashes : calmByDefault(),
      quality: o.quality === 'low' || o.quality === 'high' ? o.quality : 'auto',
    },
    held: read<Record<number, number>>('haboku.held') as Record<number, number>,
    saveProfile: () => write('haboku.profile', store.profile),
    saveOptions: () => write('haboku.settings', store.options),
    saveHeld: () => write('haboku.held', store.held),
  };
  store.saveProfile();
  return store;
}

/** The room in a /r/CODE link, or ''. */
export const linkedRoom = (): string => /^\/r\/([a-z]{4})\/?$/i.exec(location.pathname)?.[1]?.toUpperCase() ?? '';

/** Accepts a bare code or a whole pasted link. */
export function parseCode(s: string): string {
  const link = /\/r\/([a-z]{4})/i.exec(s);
  return (link ? link[1]! : s.replace(/[^a-z]/gi, '')).toUpperCase().slice(0, 4);
}
