/**
 * Notices when this device cannot keep up, and asks for a simpler picture. It steps down once. If
 * that did not make things faster, the picture was never the problem (a 30 Hz screen, battery
 * saving, a busy computer), so it steps back up and leaves it there. Two changes at most: it
 * cannot flap.
 */
import type { Quality } from '../gfx/api.ts';

/** Slower than this on average is not keeping up, on a 60 Hz screen. */
const SLOW_MS = 21;
/** Bad enough to put up with a hitch in the middle of a fight. */
const AWFUL_MS = 45;
/** The new average must be at least this much shorter to be worth the lost detail. */
const WORTH = 0.85;
const WINDOW_MS = 2000;
const WINDOWS = 2;
/** Loading, a new page, a resize: slow, but over soon. */
const GRACE_MS = 1500;
/** Nobody draws this slowly. The tab was hidden or the laptop slept. */
const GAP_MS = 1000;

export interface Pace {
  /** Milliseconds since the last picture. `quiet`: a hitch right now would hurt nobody. Returns what to switch to. */
  frame(ms: number, quiet: boolean): Quality | null;
  /** Whatever comes next is not typical, do not count it. */
  rest(): void;
  /** Start over at full detail. */
  restart(): void;
}

export function createPace(): Pace {
  let state: 'watching' | 'trying' | 'settled' = 'watching';
  let grace = GRACE_MS;
  let sum = 0;
  let n = 0;
  let windows = 0;
  let total = 0;
  let verdict = 0;
  let before = 0;

  const rest = () => {
    grace = GRACE_MS;
    sum = n = 0;
  };
  const clear = () => {
    rest();
    windows = total = verdict = 0;
  };
  return {
    rest,
    restart() {
      state = 'watching';
      clear();
    },
    frame(ms, quiet) {
      if (state === 'settled') return null;
      if (ms > GAP_MS) {
        rest();
        return null;
      }
      if (grace > 0) grace -= ms;
      else {
        sum += ms;
        n++;
      }
      if (sum >= WINDOW_MS) {
        const mean = sum / n;
        sum = n = 0;
        if (state === 'watching' && mean <= SLOW_MS) windows = total = verdict = 0;
        else {
          total += mean;
          if (++windows >= WINDOWS) {
            verdict = total / windows;
            windows = total = 0;
          }
        }
      }
      if (!verdict) return null;
      if (state === 'watching') {
        if (!quiet && verdict < AWFUL_MS) return null;
        before = verdict;
        state = 'trying';
        clear();
        return 'low';
      }
      if (verdict <= before * WORTH) {
        state = 'settled';
        return null;
      }
      if (!quiet) return null;
      state = 'settled';
      return 'high';
    },
  };
}
