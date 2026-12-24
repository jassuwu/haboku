/**
 * Decides how far ahead of the server this client lives.
 *
 * Local time runs in ticks: frame = now / TICK_MS + offset. For every input packet the server
 * reports how long before its deadline it arrived. Since we know the offset we had when we sent
 * it, each report says exactly which offset would have made that packet arrive just in time.
 * We aim for a high percentile of those, plus a little, and drift there by running time a few
 * percent fast or slow. Measuring the target directly (instead of nudging until the margin
 * looks right) keeps the loop stable no matter how long the round trip is.
 */
import { TICK_MS } from '../../shared/net/protocol.ts';

const WINDOW = 120; // reports, about 4 s
const PERCENTILE = 0.95;
/** Ticks to spare beyond that percentile. */
const SPARE = 0.6;
/** Head start over the round trip before the first report. */
const FIRST_GUESS = 2.5;
/** Falling behind costs inputs, so catch up faster than we relax. */
const MAX_FAST = 0.08;
const MAX_SLOW = 0.03;
/** Off by this many ticks: the link changed for good or the machine slept. Skip the gentle part. */
const JUMP = 14;
const RING = 256;

export class Clock {
  private offset = 0;
  private target = 0;
  private last = 0;
  private need = new Float64Array(WINDOW);
  private sorted = new Float64Array(WINDOW);
  private n = 0;
  private i = 0;
  private sentFrame = new Int32Array(RING).fill(-1);
  private sentOffset = new Float64Array(RING);
  /** Spread of packet timing, ms. */
  jitter = 0;

  /** Start (over) from the first thing we know: the server was at `frame` about rtt/2 ago. */
  anchor(frame: number, rtt: number, now: number): void {
    this.offset = this.target = frame + rtt / TICK_MS + FIRST_GUESS - now / TICK_MS;
    this.last = now;
    this.n = this.i = 0;
    this.sentFrame.fill(-1);
  }

  /** Fractional frame at `now`. */
  at(now: number): number {
    return now / TICK_MS + this.offset;
  }

  /** An input packet starting at `frame` leaves now. */
  sent(frame: number): void {
    this.sentFrame[frame % RING] = frame;
    this.sentOffset[frame % RING] = this.offset;
  }

  /** The server says the packet starting at `frame` had `margin` ticks to spare. */
  heard(frame: number, margin: number): void {
    if (frame < 0 || this.sentFrame[frame % RING] !== frame) return;
    this.need[this.i] = this.sentOffset[frame % RING]! - margin;
    this.i = (this.i + 1) % WINDOW;
    if (this.n < WINDOW) this.n++;
    const s = this.sorted.subarray(0, this.n);
    s.set(this.need.subarray(0, this.n));
    s.sort();
    const hi = s[Math.min(this.n - 1, Math.floor(this.n * PERCENTILE))]!;
    this.jitter = (hi - s[this.n >> 1]!) * TICK_MS;
    // Too few reports to trust: never go below the first guess.
    this.target = this.n < 10 ? Math.max(this.target, hi + SPARE) : hi + SPARE;
  }

  /** Let local time flow. Returns true if it had to jump. */
  advance(now: number): boolean {
    const dt = Math.max(0, now - this.last) / TICK_MS;
    this.last = now;
    const d = this.target - this.offset;
    if (Math.abs(d) > JUMP) {
      this.offset = this.target;
      return true;
    }
    // Proportional near the target, so it settles instead of buzzing around it.
    const rate = Math.max(-MAX_SLOW, Math.min(MAX_FAST, d * 0.05));
    const step = rate * dt;
    this.offset += Math.abs(step) > Math.abs(d) ? d : step;
    return false;
  }
}
