/**
 * Turns a stream of held-button samples into one mask per tick without losing or doubling a
 * press. Samples and ticks do not line up: a 144 Hz display samples twice between ticks, a
 * 30 Hz one ticks twice per sample, and late packets arrive in clumps. Each button remembers
 * how many times it flipped since the last tick and plays back at most one flip per tick.
 *
 * The client uses it between setInput() and ticks, the server for inputs that arrived late.
 */
export interface Edges {
  /** What the source holds right now. */
  want: number;
  /** What the last tick was given. */
  out: number;
  /** Flips not played back yet, per bit. */
  pending: Uint8Array;
}

const BITS = 7;
export const BUTTON_MASK = (1 << BITS) - 1;
/** More than press-release-press is a stuck queue, not intent. */
const MAX_FLIPS = 3;

export const makeEdges = (): Edges => ({ want: 0, out: 0, pending: new Uint8Array(BITS) });

export function feedEdges(e: Edges, buttons: number): void {
  const flipped = (buttons ^ e.want) & BUTTON_MASK;
  e.want = buttons & BUTTON_MASK;
  if (!flipped) return;
  for (let i = 0; i < BITS; i++) {
    if (!(flipped & (1 << i))) continue;
    const n = e.pending[i]! + 1;
    // Drop flips in pairs so the queue always ends on what is really held.
    e.pending[i] = n > MAX_FLIPS ? n - 2 : n;
  }
}

/** The mask for the next tick. */
export function takeEdges(e: Edges): number {
  for (let i = 0; i < BITS; i++) {
    if (e.pending[i]! > 0) {
      e.pending[i]!--;
      e.out ^= 1 << i;
    }
  }
  return e.out;
}

export function resetEdges(e: Edges, buttons = 0): void {
  e.want = e.out = buttons & BUTTON_MASK;
  e.pending.fill(0);
}
