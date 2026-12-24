/** A seat in a room on the server: prediction, reconciliation, reconnecting. */
import type { Sim } from '../../shared/sim/api.ts';
import type { Profile, RoomInfo, RoomSettings, SimEvent, World } from '../../shared/types.ts';
import { Reader, Writer } from '../../shared/net/bytes.ts';
import { feedEdges, makeEdges, resetEdges, takeEdges } from '../../shared/net/edges.ts';
import {
  makeBatch, MAX_BATCH, MsgPing, MsgSnapshot, NUDGE, PROTOCOL, readEvents, readHead, writeInputs,
  type ClientMsg, type ErrorCode, type FrameEvent, type Hello, type ServerMsg, type SnapshotHead,
} from '../../shared/net/protocol.ts';
import { gridAngle, SnapshotDecoder } from '../../shared/net/snapshot.ts';
import type { NetStats, Session, SessionEvents } from './api.ts';
import { Clock } from './clock.ts';
import { makeEmitter } from './emitter.ts';
import { EventGate } from './gate.ts';
import { Predictor } from './predict.ts';
import { View, type Confirmed } from './view.ts';
import type { Dial, Wire } from './wire.ts';

export interface OnlineDeps {
  sim: Sim;
  dial: Dial;
  build: string;
  /** performance.now(), the same clock update() is called with. */
  now(): number;
  /** setTimeout. Returns a canceller. */
  later(ms: number, fn: () => void): () => void;
  /** Remembers the seat across a page refresh. */
  remember?(seat: { code: string; token: string } | null): void;
}

/** Predict at most this far past the last snapshot, then wait: beyond it is fiction. */
const MAX_LEAD = 45;
/** Do not step through more than this in one frame; start over from the last snapshot instead. */
const MAX_CATCH_UP = 12;
/** update() pausing this long means the tab was hidden. */
const AWAY_MS = 1000;
/** After coming back, events older than this many frames are history, not news. */
const NEWS = 20;
/**
 * Ticks per input packet. Snapshots come every other tick, so answering at the same pace loses
 * nothing: the clock simply lives one tick further ahead. It halves what a metered host counts.
 */
const SEND_EVERY = 2;
/** Controls untouched for this many ticks: the server keeps repeating them by itself... */
const IDLE_AFTER = 180;
/** ...as long as it hears from us now and then. Well within its patience for silence. */
const IDLE_EVERY = 14;
/** The server never goes quiet, so silence is a dead line. */
const SILENCE_MS = 4000;
const OPEN_MS = 8000;
const RETRY_MS = [250, 600, 1200, 2000, 3000, 4000];
/** A little longer than the server holds the seat. */
const GIVE_UP_MS = 26_000;

const UNREACHABLE = 'Cannot reach the server. Check your connection and try again.';
const GONE = 'The room closed while you were away.';
const LOST = 'The connection to the room was lost.';

type State = 'joining' | 'live' | 'lost' | 'over';

export class OnlineSession implements Session {
  readonly kind = 'online' as const;
  room: RoomInfo = { code: '', host: -1, members: [], settings: { target: 5, isPublic: false } };
  slot = -1;
  readonly stats: NetStats = { rtt: 0, jitter: 0, lead: 0, error: 0 };

  private d: OnlineDeps;
  private hello: Hello;
  private state: State = 'joining';
  private settle: { ok: () => void; fail: (e: Error) => void } | null = null;
  private wire: Wire | null = null;
  /** Bumped per connection, so a late word from an old socket is ignored. */
  private line = 0;
  private token = '';
  private lostAt = 0;
  private attempt = 0;
  private cancelTimer: () => void = () => {};
  private countdown: () => void = () => {};
  private bus = makeEmitter<SessionEvents>();

  private decoder = new SnapshotDecoder();
  private head: SnapshotHead = { key: false, ack: 0, timedFrame: 0, margin: NaN };
  private snapFrame = -1;
  private fresh = false;
  private incoming: FrameEvent[] = [];
  private incomingIds: number[] = [];
  private scratch: FrameEvent[] = [];
  private heardAt = 0;
  private helloAt = 0;
  private startsAt = 0;

  private clock = new Clock();
  private gate = new EventGate();
  private p: Predictor | null = null;
  private v: View | null = null;
  private truth: Confirmed | null = null;

  private edges = makeEdges();
  private aim = 0;
  private usedAim = 0;
  private lastButtons = 0;
  private batch = makeBatch();
  /** Ticks since the controls last changed. */
  private idle = 0;
  private sentAt = 0;
  private w = new Writer();
  private lastUpdate = -1;
  private alpha = 0;

  private pingAt = 0;
  private pingSeq = 0;
  private pingSent = new Float64Array(32);

  constructor(d: OnlineDeps, hello: Omit<Hello, 't' | 'v' | 'build'>) {
    this.d = d;
    this.hello = { t: 'hello', v: PROTOCOL, build: d.build, ...hello };
  }

  /** Resolves once there is a world to draw. Rejects with a message for the player. */
  connect(): Promise<this> {
    return new Promise((ok, fail) => {
      this.settle = { ok: () => ok(this), fail };
      this.dial(this.hello);
    });
  }

  // -------------------------------------------------------------- connection

  private dial(hello: Hello): void {
    const line = ++this.line;
    const mine = (fn: () => void) => () => {
      if (line === this.line) fn();
    };
    this.cancelTimer();
    this.cancelTimer = this.d.later(OPEN_MS, mine(() => this.hangUp()));
    this.wire = this.d.dial({
      open: mine(() => {
        this.helloAt = this.d.now();
        this.say(hello);
      }),
      message: (data) => {
        if (line === this.line) this.receive(data);
      },
      close: mine(() => this.dropped()),
    });
  }

  /** Close our end and treat it as a drop. */
  private hangUp(): void {
    const w = this.wire;
    this.dropped();
    w?.close();
  }

  private dropped(): void {
    this.line++;
    this.wire = null;
    this.cancelTimer();
    if (this.state === 'over') return;
    if (this.state === 'joining') return this.finish(UNREACHABLE);
    const now = this.d.now();
    if (this.state === 'live') {
      this.state = 'lost';
      this.lostAt = now;
      this.attempt = 0;
    }
    if (now - this.lostAt > GIVE_UP_MS) return this.finish(LOST);
    const wait = RETRY_MS[Math.min(this.attempt, RETRY_MS.length - 1)]!;
    this.attempt++;
    this.bus.emit('reconnecting', { attempt: this.attempt });
    this.cancelTimer = this.d.later(wait, () => {
      if (this.state === 'lost') this.dial({ ...this.hello, mode: 'join', code: this.room.code, token: this.token });
    });
  }

  /** No way back. */
  private finish(reason: string): void {
    if (this.state === 'over') return;
    const joining = this.state === 'joining';
    this.shut();
    if (joining) this.settle?.fail(new Error(reason));
    else this.bus.emit('closed', { reason });
    this.settle = null;
  }

  private shut(): void {
    this.state = 'over';
    this.line++;
    this.cancelTimer();
    this.countdown();
    this.wire?.close();
    this.wire = null;
    this.d.remember?.(null);
  }

  private say(m: ClientMsg): void {
    this.wire?.send(JSON.stringify(m));
  }

  // -------------------------------------------------------------- receiving

  private receive(data: string | Uint8Array): void {
    this.heardAt = this.d.now();
    try {
      if (typeof data === 'string') this.onJson(JSON.parse(data) as ServerMsg);
      else {
        const r = new Reader(data);
        const type = r.u8();
        if (type === MsgSnapshot) this.onSnapshot(r);
        else if (type === MsgPing) this.onPong(r.uv());
      }
    } catch (err) {
      // A snapshot we cannot read leaves us without a base for the next: get a fresh one.
      if (!(err instanceof RangeError) && !(err instanceof SyntaxError)) throw err;
      this.hangUp();
    }
  }

  private onJson(m: ServerMsg): void {
    switch (m.t) {
      case 'welcome':
        this.slot = m.slot;
        this.token = m.token;
        this.snapFrame = -1;
        this.incoming.length = this.incomingIds.length = 0;
        this.stats.rtt = Math.max(1, this.d.now() - this.helloAt);
        this.pingAt = 0;
        this.setRoom(m.room);
        this.d.remember?.({ code: m.room.code, token: m.token });
        break;
      case 'room':
        this.setRoom(m.room);
        this.bus.emit('room', this.room);
        break;
      case 'emote':
        this.bus.emit('emote', { slot: m.slot, emote: m.n });
        break;
      case 'error':
        this.onError(m.code, m.message);
        break;
    }
  }

  private onError(code: ErrorCode, message: string): void {
    // During a restart or a crush the room may still come back; keep knocking.
    if (this.state !== 'joining' && (code === 'closing' || code === 'busy')) return;
    this.finish(this.state === 'lost' && code === 'noroom' ? GONE : message);
  }

  private setRoom(room: RoomInfo): void {
    this.room = room;
    this.countdown();
    if (room.startsIn === undefined) return;
    // The server only speaks when the plan changes; count the seconds here.
    this.startsAt = this.d.now() + room.startsIn * 1000;
    const tick = () => {
      this.countdown = this.d.later(1000, () => {
        if (this.room.startsIn === undefined || this.state === 'over') return;
        this.room = { ...this.room, startsIn: Math.max(0, Math.round((this.startsAt - this.d.now()) / 1000)) };
        this.bus.emit('room', this.room);
        if (this.room.startsIn! > 0) tick();
      });
    };
    tick();
  }

  private onPong(seq: number): void {
    if (seq === NUDGE) {
      // A host that cannot ping by itself asks whether we are still here. Hidden tabs are.
      this.pingAt = 0;
      return this.ping(this.d.now());
    }
    const at = this.pingSent[seq % 32]!;
    if (seq > this.pingSeq || this.pingSeq - seq >= 32 || !at) return;
    const ms = this.d.now() - at;
    this.stats.rtt += (ms - this.stats.rtt) * (seq < 4 ? 0.5 : 0.2);
  }

  private onSnapshot(r: Reader): void {
    const frame = readHead(r, this.head);
    const first = readEvents(r, frame, this.scratch);
    const world = this.decoder.read(r, frame, this.head.key);
    for (let i = 0; i < this.scratch.length; i++) {
      const f = this.scratch[i]!;
      f.e.tick += world.tick;
      this.incoming.push(f);
      this.incomingIds.push(first + i);
    }
    // Hidden tabs keep receiving but nobody takes: forget what will be stale anyway.
    if (this.incoming.length > 600) {
      this.incoming.splice(0, 300);
      this.incomingIds.splice(0, 300);
    }
    if (this.head.margin === this.head.margin) this.clock.heard(this.head.timedFrame, this.head.margin);
    this.snapFrame = frame;
    this.fresh = true;
    if (this.state !== 'live') this.goLive(world, frame);
  }

  /** First snapshot of a connection. */
  private goLive(world: World, frame: number): void {
    const now = this.d.now();
    const again = this.state === 'lost';
    this.cancelTimer();
    this.clock.anchor(frame, this.stats.rtt, now);
    this.gate.reset();
    this.gate.me = this.slot;
    if (!this.p) {
      this.p = new Predictor(this.d.sim, world, (events, f) => this.gate.predicted(events, f));
      this.v = new View(world, this.d.sim.cloneWorld);
    }
    this.p.me = this.v!.me = this.slot;
    this.truth = { world, lead: 0, broken: this.gate.broken };
    resetEdges(this.edges, 0);
    this.batch.n = 0;
    this.p.replay(world, frame, frame);
    this.v!.settle();
    this.v!.build(this.p.prev, this.p.cur, 1, 0, this.truth);
    this.lastUpdate = now;
    this.state = 'live';
    if (again) {
      this.bus.emit('reconnected', undefined);
      this.bus.emit('room', this.room);
    } else {
      this.settle?.ok();
      this.settle = null;
    }
  }

  // -------------------------------------------------------------- each frame

  setInput(buttons: number, aim: number): void {
    feedEdges(this.edges, buttons);
    if (Number.isFinite(aim)) this.aim = aim;
  }

  update(now: number): void {
    const { p, v, clock } = this;
    if (!p || !v || this.state === 'over') return;
    const dt = Math.max(0, now - this.lastUpdate);
    this.lastUpdate = now;
    const away = dt > AWAY_MS;
    if (away) this.welcomeBack(now);
    if (this.state !== 'live') return;
    if (now - this.heardAt > SILENCE_MS) return this.hangUp();
    this.ping(now);

    let jumped = clock.advance(now) || away;
    // The server's present is the least we can live in (a slept laptop stops our clock, not its).
    if (clock.at(now) < this.snapFrame) {
      clock.anchor(this.snapFrame, this.stats.rtt, now);
      jumped = true;
    }
    const at = clock.at(now);
    let want = Math.floor(at);
    let alpha = at - want;
    if (want > this.snapFrame + MAX_LEAD) {
      want = this.snapFrame + MAX_LEAD;
      alpha = 1;
    }

    const leap = jumped || want - p.frame > MAX_CATCH_UP || want < p.frame;
    // A packet holds consecutive frames, so what is waiting has to leave before the numbers jump.
    if (leap) this.sendInputs();
    if (this.fresh || leap) this.reconcile(leap ? want : p.frame, leap);
    if (away) v.settle();
    while (p.frame < want) this.tick();
    if (this.batch.n >= SEND_EVERY) {
      if (this.idle >= IDLE_AFTER && p.frame - this.sentAt < IDLE_EVERY) this.batch.n = 0;
      else this.sendInputs();
    }

    this.alpha = alpha;
    this.stats.lead = p.frame - this.snapFrame;
    this.stats.jitter = clock.jitter;
    this.truth!.lead = p.frame - this.snapFrame;
    // The mouse is more recent than the last tick. Use it unless the fighter cannot turn.
    const me = this.slot >= 0 ? p.cur.players[this.slot] : undefined;
    v.liveAim = me && me.alive && Math.abs(me.aim - this.usedAim) < 1e-9 ? this.aim : NaN;
    v.build(p.prev, p.cur, alpha, dt, this.truth);
  }

  /** Take in what the server said since the last frame. */
  private reconcile(frame: number, leap: boolean): void {
    const p = this.p!;
    const v = this.v!;
    this.fresh = false;
    for (let i = 0; i < this.incoming.length; i++) this.gate.confirmed(this.incoming[i]!.e, this.incoming[i]!.frame, this.incomingIds[i]!);
    this.incoming.length = this.incomingIds.length = 0;
    this.gate.settle(this.snapFrame, this.head.ack);
    this.gate.rewind();

    const me = this.slot >= 0 ? p.cur.players[this.slot]! : null;
    const x = me?.x ?? 0;
    const y = me?.y ?? 0;
    const alive = me?.alive;
    const round = p.cur.round;
    p.replay(this.decoder.world, this.snapFrame, Math.max(frame, this.snapFrame));
    const now = me && p.cur.players[this.slot]!;
    if (!leap && now && alive && now.alive && round === p.cur.round) this.stats.error = Math.hypot(now.x - x, now.y - y);
    v.correct(p.prev, p.cur, this.alpha);
  }

  private tick(): void {
    const p = this.p!;
    const b = this.batch;
    const buttons = takeEdges(this.edges);
    const aim = gridAngle(this.aim);
    this.idle = buttons === this.lastButtons && aim === this.usedAim ? this.idle + 1 : 0;
    this.lastButtons = buttons;
    this.usedAim = aim;
    p.setInput(p.frame, buttons, aim);
    if (b.n === 0) b.first = p.frame;
    if (b.n < MAX_BATCH) {
      b.buttons[b.n] = buttons;
      b.aim[b.n++] = this.usedAim;
    }
    p.step();
  }

  private sendInputs(): void {
    const b = this.batch;
    if (b.n && this.wire) {
      writeInputs(this.w.reset(), b);
      this.clock.sent(b.first);
      this.wire.send(this.w.done());
      this.sentAt = b.first + b.n;
    }
    b.n = 0;
  }

  /** rAF stopped for a while. Snapshots kept arriving, so the present is already here. */
  private welcomeBack(now: number): void {
    // If they did not (the machine slept), give the line a moment before calling it dead.
    this.heardAt = Math.max(this.heardAt, now - SILENCE_MS + 1500);
    resetEdges(this.edges, this.edges.want);
    const old = this.snapFrame - NEWS;
    let n = 0;
    for (let i = 0; i < this.incoming.length; i++) {
      if (this.incoming[i]!.frame < old) continue;
      this.incoming[n] = this.incoming[i]!;
      this.incomingIds[n++] = this.incomingIds[i]!;
    }
    this.incoming.length = this.incomingIds.length = n;
    const out = this.gate.out;
    n = 0;
    for (const f of out) if (f.frame >= old) out[n++] = f;
    out.length = n;
  }

  private ping(now: number): void {
    if (now < this.pingAt || !this.wire) return;
    this.pingAt = now + (this.pingSeq < 5 ? 200 : 2000);
    this.pingSent[++this.pingSeq % 32] = now;
    const w = this.w.reset();
    w.u8(MsgPing);
    w.uv(this.pingSeq);
    w.uv(Math.min(999, Math.round(this.stats.rtt)));
    this.wire.send(w.done());
  }

  /** The page is about to be hidden: let go of everything instead of running off a cliff. */
  release(): void {
    if (this.state !== 'live' || !this.p) return;
    this.setInput(0, this.aim);
    this.sendInputs();
    this.batch.n = 2;
    this.batch.first = this.p.frame;
    this.batch.buttons.fill(0, 0, 2);
    this.batch.aim.fill(gridAngle(this.aim), 0, 2);
    this.sendInputs();
  }

  get view(): World {
    return this.v!.world;
  }

  takeEvents(): SimEvent[] {
    const out = this.gate.out.map((f) => f.e);
    this.gate.out.length = 0;
    return out;
  }

  // -------------------------------------------------------------- talking

  on<K extends keyof SessionEvents>(k: K, fn: (e: SessionEvents[K]) => void): () => void {
    return this.bus.on(k, fn);
  }
  setReady(v: boolean): void {
    this.say({ t: 'ready', v });
  }
  start(): void {
    this.say({ t: 'start' });
  }
  addBot(skill: number): void {
    this.say({ t: 'bot', skill });
  }
  kick(slot: number): void {
    this.say({ t: 'kick', slot });
  }
  setSettings(s: Partial<RoomSettings>): void {
    this.say({ t: 'settings', s });
  }
  setProfile(p: Profile): void {
    this.hello.profile = p;
    this.say({ t: 'profile', p });
  }
  emote(n: number): void {
    this.say({ t: 'emote', n });
  }
  leave(): void {
    if (this.state === 'over') return;
    this.say({ t: 'leave' });
    this.shut();
  }
}
