/** A 60 Hz heartbeat that does not drift, and stops when there is nothing to do. */
import { TICK_MS } from '../shared/net/protocol.ts';

export interface Loop {
  /** Start beating if asleep. */
  wake(): void;
  stop(): void;
  readonly awake: boolean;
  /** Share of the time budget spent inside `tick`, smoothed. 1 = the machine is full. */
  readonly load: number;
}

/** Behind by more than this (laptop slept, debugger) we shrug and carry on from now. */
const GIVE_UP_MS = 250;
/** Timers have millisecond resolution; close enough counts. */
const EARLY_MS = 0.6;

/** `tick` returns false when it has nothing left to run. */
export function makeLoop(tick: () => boolean, now: () => number = () => performance.now()): Loop {
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Deadlines are base + n * TICK_MS, never "last time plus a bit", so errors cannot add up. */
  let base = 0;
  let n = 0;
  let load = 0;

  function beat() {
    timer = null;
    const start = now();
    if (start - (base + n * TICK_MS) > GIVE_UP_MS) {
      base = start;
      n = 0;
    }
    let alive = true;
    let done = 0;
    while (alive && base + n * TICK_MS <= now() + EARLY_MS) {
      alive = tick();
      n++;
      done++;
    }
    const end = now();
    if (done) load += ((end - start) / (done * TICK_MS) - load) * 0.02;
    if (!alive) {
      load = 0;
      return;
    }
    timer = setTimeout(beat, Math.max(0, Math.floor(base + n * TICK_MS - end)));
  }

  return {
    wake() {
      if (timer) return;
      base = now();
      n = 1;
      timer = setTimeout(beat, TICK_MS);
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
    get awake() {
      return timer !== null;
    },
    get load() {
      return load;
    },
  };
}
