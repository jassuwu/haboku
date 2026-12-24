/**
 * Decides when each simulation event is heard, so that it is heard exactly once.
 *
 * The same jump can come up many times: predicted when the key goes down, predicted again in
 * every re-simulation until the server catches up, and finally confirmed by the server, perhaps
 * a few ticks away from where we first guessed it.
 *
 *  - What the local player causes is played at the first prediction, and an entry is left in a
 *    ledger. Later predictions and the confirmation find the entry and stay silent.
 *  - Everything else (others' actions, every death, every phase change) is played when the
 *    server confirms it, and its predictions are ignored.
 *
 * Matching is by what happened (type, actor, target, kind), not by exact tick. Each entry
 * absorbs at most one event per pass over the timeline and exactly one confirmation, which is
 * what keeps six quick crossbow bolts six.
 */
import { Ev, type SimEvent } from '../../shared/types.ts';
import type { FrameEvent } from '../../shared/net/protocol.ts';

/** Which field names the one who caused it. Types not listed always wait for the server. */
const CAUSED_BY: Partial<Record<number, 'a' | 'b'>> = {
  [Ev.Jump]: 'a',
  [Ev.WallJump]: 'a',
  [Ev.Land]: 'a',
  [Ev.Swing]: 'a',
  [Ev.Shoot]: 'a',
  [Ev.Hit]: 'a',
  [Ev.Block]: 'a',
  [Ev.Parry]: 'a',
  [Ev.Explode]: 'a',
  [Ev.PickUp]: 'a',
  [Ev.ThrowWeapon]: 'a',
  [Ev.Empty]: 'a',
  [Ev.Stick]: 'a',
  [Ev.Bounce]: 'a',
  [Ev.Bolt]: 'a',
  [Ev.Gust]: 'a',
  [Ev.Hook]: 'a',
  [Ev.Dragon]: 'a',
  [Ev.Ignite]: 'a',
  [Ev.Deflect]: 'b',
  [Ev.Paint]: 'a',
};

/** How far prediction and truth may disagree about when something happened, in ticks. */
export const SLACK = 12;

interface Entry {
  t: number;
  a: number;
  b: number;
  k: number;
  frame: number;
  /** Frame by which the server had seen the input behind this. Infinity until then. */
  due: number;
  pass: number;
}

export class EventGate {
  /** Local slot. */
  me = -1;
  /** Ready to be taken by the app. */
  readonly out: FrameEvent[] = [];
  /** Stage chunks whose breaking was already shown ahead of the server. */
  readonly broken = new Uint8Array(1024);

  private ledger: Entry[] = [];
  private pass = 0;
  private lastId = 0;

  /** New connection or new seat: nothing predicted so far will ever be confirmed. */
  reset(): void {
    this.ledger.length = 0;
    this.lastId = 0;
    this.broken.fill(0);
  }

  /** The timeline is about to be simulated again from an earlier frame. */
  rewind(): void {
    this.pass++;
  }

  /** All events of one predicted tick, in order. */
  predicted(events: readonly SimEvent[], frame: number): void {
    let mine = false;
    for (const e of events) {
      if (e.t === Ev.Explode) mine = e.a === this.me;
      // The hole belongs to the blast that made it.
      const now = e.t === Ev.Break ? mine : this.causedByMe(e);
      if (!now) continue;
      const seen = this.match(e, frame, true);
      if (seen) {
        seen.pass = this.pass;
        seen.frame = frame;
        continue;
      }
      if (e.t === Ev.Break && e.k >= 0) this.broken[e.k] = 1;
      this.ledger.push({ t: e.t, a: e.a, b: e.b, k: e.k, frame, due: Infinity, pass: this.pass });
      this.out.push({ frame, e });
    }
  }

  /** One event from the server. Ids only go up, so a repeat is easy to spot. */
  confirmed(e: SimEvent, frame: number, id: number): void {
    if (id <= this.lastId) return;
    this.lastId = id;
    const seen = this.match(e, frame, false);
    if (seen) this.ledger.splice(this.ledger.indexOf(seen), 1);
    else this.out.push({ frame, e });
  }

  /** After the confirmations of a snapshot: forget predictions that can no longer come true. */
  settle(frame: number, ack: number): void {
    let n = 0;
    for (const s of this.ledger) {
      if (s.due === Infinity && ack >= s.frame) s.due = Math.max(frame, s.frame);
      if (frame <= s.due + SLACK) this.ledger[n++] = s;
    }
    this.ledger.length = n;
  }

  private causedByMe(e: SimEvent): boolean {
    const who = CAUSED_BY[e.t];
    return who !== undefined && this.me >= 0 && e[who] === this.me;
  }

  /** The entry this event is an echo of. The exact frame wins, then the oldest within reach. */
  private match(e: SimEvent, frame: number, predicting: boolean): Entry | null {
    let first: Entry | null = null;
    for (const s of this.ledger) {
      if (s.t !== e.t || s.a !== e.a || s.b !== e.b || s.k !== e.k) continue;
      if (predicting) {
        if (s.pass === this.pass || Math.abs(frame - s.frame) > SLACK) continue;
      } else {
        // An input stuck in the network acts when it gets there, however late that is.
        if (frame < s.frame - SLACK || frame > (s.due === Infinity ? Infinity : Math.max(s.due, s.frame) + SLACK)) continue;
      }
      if (s.frame === frame) return s;
      if (!first || s.frame < first.frame) first = s;
    }
    return first;
  }
}
