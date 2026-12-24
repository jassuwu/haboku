/**
 * One room: who is in it, the world they fight in, and what each of them is told.
 *
 * Knows nothing about sockets, processes or wall clocks. The server, local play in the
 * browser and the test harness all drive this same class through `RoomDeps`.
 */
import { MAX_PLAYERS, SNAPSHOT_EVERY } from '../constants.ts';
import type { Bot, MakeBot } from '../bot/api.ts';
import type { Sim } from '../sim/api.ts';
import { Phase, type Input, type Member, type Profile, type RoomInfo, type RoomSettings, type SimEvent, type World } from '../types.ts';
import { Reader, Writer } from './bytes.ts';
import { feedEdges, makeEdges, resetEdges, takeEdges, type Edges } from './edges.ts';
import { makeBucket, take, type Bucket } from './limits.ts';
import { botProfile, cleanProfile } from './names.ts';
import {
  cleanSettings, DEFAULT_SETTINGS, EMOTE_COUNT, errorMsg, makeBatch, MsgInput, MsgPing, readInputs, TICK_MS, writeEvents, writeHead,
  type ErrorCode, type FrameEvent, type ServerMsg, type SnapshotHead,
} from './protocol.ts';
import { SnapshotEncoder } from './snapshot.ts';

export interface RoomDeps {
  sim: Sim;
  makeBot: MakeBot;
  /** Milliseconds, monotonic. */
  now(): number;
  /** [0,1). Also makes reconnect tokens, so give the server a strong one. */
  random(): number;
  /** Returns false when the message was not queued because the peer is clogged. */
  send(peer: number, data: string | Uint8Array<ArrayBuffer>): boolean;
  /** Hang up. Anything already sent should still arrive. */
  drop(peer: number): void;
}

export interface RoomOpts {
  code: string;
  settings?: Partial<RoomSettings>;
  seed?: number;
  /** Start on this LEVELS index instead of the lobby stage. In local play, stay there. */
  level?: number;
  /** In-process play: no snapshots, no countdowns, never collected, ticks without peers. */
  local?: boolean;
}

/** What anyone holding the code may know. */
export interface RoomCard {
  host: string;
  /** People. Bots make way for them, so `players < max` means there is room. */
  players: number;
  max: number;
  playing: boolean;
}

/** How long a dropped player's slot waits for them. */
export const HOLD_MS = 20_000;
/** A host who is gone this long hands over the room. */
const HOST_GRACE_MS = 5_000;
/** Silence after which held buttons are let go, so a frozen tab does not run off a cliff. */
const STALE_INPUT_MS = 500;
/** Public rooms: bots walk in FILL_MS before the match starts by itself. */
const ALONE_MS = 15_000;
const TOGETHER_MS = 12_000;
const FILL_MS = 3_000;
const LATECOMER_MS = 8_000;
const MAX_WAIT_MS = 40_000;
const READY_MS = 3_000;
const FILL_TO = 4;
const RESULTS_PUBLIC_MS = 25_000;
const RESULTS_MS = 120_000;

/** World.ts while people can only watch bots. A whole number of 1/256ths, so timers survive the wire exactly. */
const FAST = 29 / 16;

const RING = 128;

interface Seat {
  slot: number;
  profile: Profile;
  /** -1 for bots and for people who dropped. */
  peer: number;
  bot: Bot | null;
  skill: number;
  /** A bot the room added by itself; the first to make space. */
  auto: boolean;
  token: string;
  origin: string;
  ready: boolean;
  ping: number;
  joinedAt: number;
  goneAt: number;
  emotes: Bucket;

  input: Input;
  edges: Edges;
  tag: Int32Array;
  buttons: Uint8Array;
  aim: Float64Array;
  /** Newest frame whose input reached `edges`. */
  fed: number;
  heardAt: number;

  needKey: boolean;
  head: SnapshotHead;
}

export class Room {
  readonly code: string;
  readonly settings: RoomSettings;
  readonly world: World;
  /** Steps taken. World.tick may restart; this never does, so inputs and snapshots are numbered by it. */
  frame = 0;
  host = -1;
  /** Snapshot traffic, for load tests and the health page. */
  sent = { snapshots: 0, bytes: 0, keys: 0 };
  /** Inputs by how they fared: there in time, or not there when needed. Clients skip untouched controls, which count as neither. */
  inputStats = { punctual: 0, missing: 0 };

  private d: RoomDeps;
  private local: boolean;
  private seats: Seat[] = [];
  private banned = new Set<string>();
  private lastTickAt: number;
  /** Local play only: stay on this stage, -1 to travel. */
  private pin: number;

  private startAt = Infinity;
  private byReady = false;
  private lobbySince: number;
  private filled = false;
  private resultsUntil = Infinity;
  private dirty = false;
  private pingsAt = 0;

  private inputs: (Input | undefined)[] = new Array(MAX_PLAYERS).fill(undefined);
  private stepEvents: SimEvent[] = [];
  private outbox: FrameEvent[] = [];
  private nextEvent = 1;
  private enc = new SnapshotEncoder();
  private batch = makeBatch();
  private wEvents = new Writer();
  private wDelta = new Writer();
  private wKey = new Writer();
  private wOut = new Writer();

  constructor(o: RoomOpts, d: RoomDeps) {
    this.d = d;
    this.code = o.code;
    this.local = !!o.local;
    this.settings = { ...DEFAULT_SETTINGS, ...cleanSettings(o.settings) };
    if (o.local && o.settings?.target) this.settings.target = o.settings.target;
    const seed = o.seed ?? Math.floor(d.random() * 2 ** 31);
    this.world = d.sim.createWorld({ seed, target: this.settings.target, ...(o.level === undefined ? {} : { level: o.level }) });
    this.pin = o.local && o.level !== undefined ? o.level : -1;
    this.lastTickAt = this.lobbySince = d.now();
  }

  // -------------------------------------------------------------- people

  get size(): number {
    return this.seats.length;
  }
  get humans(): number {
    let n = 0;
    for (const s of this.seats) if (!s.bot) n++;
    return n;
  }
  /** Humans with a live connection. */
  get online(): number {
    let n = 0;
    for (const s of this.seats) if (s.peer >= 0) n++;
    return n;
  }
  /** Nobody left and nobody expected back. */
  get dead(): boolean {
    return !this.local && this.humans === 0;
  }
  /** A stranger looking for a game could be put here. */
  get open(): boolean {
    return this.settings.isPublic && this.online > 0 && this.humans < MAX_PLAYERS;
  }
  slotOf(peer: number): number {
    return this.seatOf(peer)?.slot ?? -1;
  }

  /** Seat a peer, or say why not. On success it has been sent a welcome. */
  join(peer: number, who: { profile: unknown; token?: unknown }, origin = ''): ErrorCode | null {
    const now = this.d.now();
    const back = typeof who.token === 'string' && who.token ? this.seats.find((s) => !s.bot && s.token === who.token) : undefined;
    if (back) {
      if (back.peer >= 0 && back.peer !== peer) this.refuse(back.peer, 'replaced');
      back.peer = peer;
      back.goneAt = 0;
      back.profile = cleanProfile(who.profile);
      this.plug(back, now);
      if (this.host < 0) this.passHost();
      this.changed();
      this.welcome(back);
      return null;
    }
    if (origin && this.banned.has(origin)) return 'kicked';
    if (this.seats.length >= MAX_PLAYERS && !this.dismissBot(false)) return 'full';
    const seat = this.addSeat(cleanProfile(who.profile), now);
    seat.peer = peer;
    seat.origin = origin;
    this.plug(seat, now);
    if (this.host < 0) this.host = seat.slot;
    if (this.settings.isPublic) {
      // Bots only keep the seat warm.
      if (this.seats.length > FILL_TO) this.dismissBot(true);
      // Give newcomers time to land before the match starts under them.
      if (this.startAt < Infinity) this.startAt = Math.min(Math.max(this.startAt, now + LATECOMER_MS), Math.max(now + READY_MS, this.lobbySince + MAX_WAIT_MS));
    }
    this.changed();
    this.welcome(seat);
    return null;
  }

  /** The connection died. The slot waits HOLD_MS. */
  disconnect(peer: number): void {
    const s = this.seatOf(peer);
    if (!s) return;
    s.peer = -1;
    s.goneAt = this.d.now();
    s.ready = false;
    this.changed();
  }

  /** They meant it. */
  leave(peer: number): void {
    const s = this.seatOf(peer);
    if (s) this.removeSeat(s);
  }

  addBot(skill: number, auto = false): boolean {
    if (this.seats.length >= MAX_PLAYERS) return false;
    const seat = this.addSeat(botProfile(this.d.random, this.seats.map((s) => s.profile)), this.d.now());
    seat.skill = Math.min(2, Math.max(0, Math.round(skill)));
    seat.auto = auto;
    seat.ready = true;
    seat.bot = this.d.makeBot(seat.slot, seat.skill, Math.floor(this.d.random() * 2 ** 31));
    this.changed();
    return true;
  }

  private addSeat(profile: Profile, now: number): Seat {
    let slot = 0;
    while (this.seats.some((s) => s.slot === slot)) slot++;
    const seat: Seat = {
      slot, profile, peer: -1, bot: null, skill: 0, auto: false, token: this.makeToken(), origin: '', ready: false, ping: 0,
      joinedAt: now, goneAt: 0, emotes: makeBucket(1.6, 3, now),
      input: { buttons: 0, aim: 0 }, edges: makeEdges(), tag: new Int32Array(RING).fill(-1), buttons: new Uint8Array(RING), aim: new Float64Array(RING), fed: -1, heardAt: now,
      needKey: true, head: { key: true, ack: 0, timedFrame: 0, margin: NaN },
    };
    this.seats.push(seat);
    this.seats.sort((a, b) => a.slot - b.slot);
    this.d.sim.addPlayer(this.world, slot);
    return seat;
  }

  private removeSeat(s: Seat): void {
    this.seats.splice(this.seats.indexOf(s), 1);
    this.inputs[s.slot] = undefined;
    this.d.sim.removePlayer(this.world, s.slot);
    if (this.host === s.slot) this.passHost();
    // A match against nobody is not a match.
    if (!this.local && this.seats.length < 2 && this.world.phase !== Phase.Lobby) this.toLobby();
    this.changed();
  }

  /** Frees a slot held by a bot. */
  private dismissBot(autoOnly: boolean): boolean {
    const bots = this.seats.filter((s) => s.bot && (s.auto || !autoOnly));
    const victim = bots.find((s) => s.auto) ?? bots[bots.length - 1];
    if (!victim) return false;
    this.removeSeat(victim);
    return true;
  }

  private passHost(): void {
    let best: Seat | null = null;
    for (const s of this.seats) {
      if (s.bot) continue;
      if (!best || (s.peer >= 0 && best.peer < 0) || (s.peer >= 0 === best.peer >= 0 && s.joinedAt < best.joinedAt)) best = s;
    }
    this.host = best ? best.slot : -1;
  }

  private seatOf(peer: number): Seat | undefined {
    return peer < 0 ? undefined : this.seats.find((s) => s.peer === peer);
  }

  private makeToken(): string {
    let t = '';
    while (t.length < 24) t += Math.floor(this.d.random() * 36 ** 5).toString(36).padStart(5, '0');
    return t;
  }

  /** Fresh connection: forget everything about the old one's timing. */
  private plug(s: Seat, now: number): void {
    s.needKey = true;
    s.heardAt = now;
    s.tag.fill(-1);
    s.fed = this.frame - 1;
    s.head.ack = this.frame;
    s.head.margin = NaN;
    resetEdges(s.edges);
  }

  // -------------------------------------------------------------- messages

  /** A parsed JSON message. Everything in it is untrusted. */
  control(peer: number, m: Record<string, unknown>): void {
    const s = this.seatOf(peer);
    if (!s) return;
    const host = s.slot === this.host;
    switch (m.t) {
      case 'ready':
        if (typeof m.v === 'boolean' && m.v !== s.ready) {
          s.ready = m.v;
          this.changed();
        }
        break;
      case 'start':
        if (host) this.start();
        break;
      case 'bot':
        if (host && typeof m.skill === 'number' && Number.isFinite(m.skill)) this.addBot(m.skill);
        break;
      case 'kick': {
        const v = this.seats.find((x) => x.slot === m.slot);
        if (!host || !v || v === s) break;
        // Friends share a router, so an address is only shut out of rooms full of strangers.
        if (this.settings.isPublic && v.origin) this.banned.add(v.origin);
        const p = v.peer;
        this.removeSeat(v);
        if (p >= 0) this.refuse(p, 'kicked');
        break;
      }
      case 'settings':
        if (host) this.setSettings(m.s);
        break;
      case 'profile':
        s.profile = cleanProfile(m.p);
        this.changed();
        break;
      case 'emote':
        if (Number.isInteger(m.n) && (m.n as number) >= 0 && (m.n as number) < EMOTE_COUNT && take(s.emotes, this.d.now())) {
          this.broadcast({ t: 'emote', slot: s.slot, n: m.n as number });
        }
        break;
      case 'leave':
        this.leave(peer);
        break;
    }
  }

  /** Inputs and pings. Returns false if the message made no sense. */
  binary(peer: number, data: Uint8Array): boolean {
    const s = this.seatOf(peer);
    if (!s) return true;
    try {
      const r = new Reader(data);
      const type = r.u8();
      if (type === MsgInput) {
        if (!readInputs(r, this.batch)) return false;
        const b = this.batch;
        const now = this.d.now();
        s.heardAt = now;
        const toNext = Math.min(1, Math.max(0, 1 - (now - this.lastTickAt) / TICK_MS));
        const margin = b.first - this.frame + toNext;
        if (!(margin >= s.head.margin)) {
          s.head.margin = Math.max(-600, Math.min(600, margin));
          s.head.timedFrame = b.first;
        }
        for (let i = 0; i < b.n; i++) this.input(s, b.first + i, b.buttons[i]!, b.aim[i]!);
        return true;
      }
      if (type === MsgPing) {
        const seq = r.uv();
        s.ping = Math.min(999, r.uv());
        const w = this.wOut.reset();
        w.u8(MsgPing);
        w.uv(seq);
        this.d.send(peer, w.done());
        return true;
      }
    } catch {
      // Fall through: truncated or oversized numbers.
    }
    return false;
  }

  /** In-process players skip the wire. */
  hold(peer: number, buttons: number, aim: number): void {
    const s = this.seatOf(peer);
    if (!s) return;
    s.heardAt = this.d.now();
    this.input(s, this.frame, buttons, aim);
  }

  /** Aim used on the last tick by whoever sits there. */
  aimOf(slot: number): number {
    return this.seats.find((s) => s.slot === slot)?.input.aim ?? NaN;
  }

  private input(s: Seat, frame: number, buttons: number, aim: number): void {
    if (frame >= this.frame + RING) return;
    if (frame + 1 > s.head.ack) s.head.ack = frame + 1;
    if (frame >= this.frame) {
      const i = frame % RING;
      s.tag[i] = frame;
      s.buttons[i] = buttons;
      s.aim[i] = aim;
    } else if (frame > s.fed) {
      // Too late for its own tick. The presses in it still happen, on the next ones.
      this.inputStats.missing++;
      s.fed = frame;
      feedEdges(s.edges, buttons);
      s.input.aim = aim;
    }
  }

  start(): void {
    if (this.world.phase === Phase.Lobby) this.startMatch();
    else if (this.world.phase === Phase.MatchEnd) this.rematch();
  }

  setSettings(raw: unknown): void {
    const s = cleanSettings(raw);
    if (s.isPublic !== undefined && s.isPublic !== this.settings.isPublic) {
      this.startAt = Infinity;
      this.lobbySince = this.d.now();
      this.filled = false;
    }
    Object.assign(this.settings, s);
    if (this.world.phase === Phase.Lobby) this.world.target = this.settings.target;
    this.changed();
  }

  // -------------------------------------------------------------- match flow

  /** Straight into the next match, or to the lobby when nobody is left to fight. */
  private rematch(): void {
    this.toLobby();
    if (this.seats.filter((s) => s.bot || s.peer >= 0).length >= 2) this.startMatch();
  }

  private startMatch(): void {
    if (!this.local) while (this.seats.length < 2 && this.addBot(this.settings.isPublic ? 0 : 1, true));
    this.startAt = Infinity;
    for (const s of this.seats) s.ready = !!s.bot;
    this.world.target = this.settings.target;
    this.d.sim.startMatch(this.world);
    this.pinStage();
    this.changed();
  }

  private toLobby(): void {
    this.d.sim.toLobby(this.world);
    this.world.target = this.settings.target;
    for (const s of this.seats) s.ready = !!s.bot;
    this.startAt = Infinity;
    this.resultsUntil = Infinity;
    this.filled = false;
    this.lobbySince = this.d.now();
    this.changed();
  }

  /** Everything that runs on a wall clock rather than on ticks. */
  private housekeeping(now: number): void {
    if (this.local) return;
    for (const s of this.seats) {
      if (s.bot || s.peer >= 0 || now - s.goneAt < HOLD_MS) continue;
      this.removeSeat(s);
      break; // the list changed; the rest can wait a tick
    }
    const h = this.seats.find((s) => s.slot === this.host);
    if (h && h.peer < 0 && now - h.goneAt > HOST_GRACE_MS && this.online > 0) {
      this.passHost();
      this.changed();
    }
    if (!this.online) {
      this.startAt = Infinity;
      return;
    }

    const allReady = this.seats.length >= 2 && this.seats.every((s) => s.ready || (!s.bot && s.peer < 0));
    if (this.world.phase === Phase.Lobby) {
      const before = this.startAt;
      if (allReady && this.online >= 2) {
        this.startAt = Math.min(this.startAt, now + READY_MS);
        this.byReady = true;
      } else {
        if (this.byReady) this.startAt = Infinity;
        this.byReady = false;
        if (this.settings.isPublic && this.startAt === Infinity) this.startAt = now + (this.online === 1 ? ALONE_MS : TOGETHER_MS);
      }
      if (this.settings.isPublic && !this.filled && now >= this.startAt - FILL_MS) {
        this.filled = true;
        // Strangers get gentle company: an Easy one first, never a Hard one.
        while (this.seats.length < FILL_TO && this.addBot(this.seats.some((s) => s.bot) && this.d.random() < 0.5 ? 1 : 0, true));
      }
      if (now >= this.startAt) this.startMatch();
      if (this.startAt !== before) this.changed();
    } else if (this.world.phase === Phase.MatchEnd) {
      if (this.resultsUntil === Infinity) this.resultsUntil = now + (this.settings.isPublic ? RESULTS_PUBLIC_MS : RESULTS_MS);
      if (now >= this.resultsUntil) this.toLobby();
      else if (allReady) this.rematch();
    }

    if (now >= this.pingsAt) {
      this.pingsAt = now + 2000;
      this.changed();
    }
  }

  // -------------------------------------------------------------- the clock

  /** One 60th of a second. Returns the events of this tick (reused array). */
  tick(): readonly SimEvent[] {
    const now = this.d.now();
    this.housekeeping(now);
    const ev = this.stepEvents;
    ev.length = 0;
    // With nobody watching, time stands still until they return or the room is collected.
    if (!this.local && this.online === 0) return ev;

    for (const s of this.seats) {
      if (s.bot) {
        const b = s.bot.think(this.world);
        s.input.buttons = b.buttons;
        s.input.aim = b.aim;
      } else {
        const i = this.frame % RING;
        if (s.tag[i] === this.frame) {
          this.inputStats.punctual++;
          s.fed = this.frame;
          feedEdges(s.edges, s.buttons[i]!);
          s.input.aim = s.aim[i]!;
        } else {
          if (now - s.heardAt > STALE_INPUT_MS) feedEdges(s.edges, 0);
        }
        s.input.buttons = takeEdges(s.edges);
      }
      this.inputs[s.slot] = s.input;
    }
    this.d.sim.step(this.world, this.inputs, ev);
    this.pace();
    this.frame++;
    this.lastTickAt = now;
    this.pinStage();
    if (!this.local) {
      for (const e of ev) this.outbox.push({ frame: this.frame, e });
      if (this.frame % SNAPSHOT_EVERY === 0) this.snapshot();
      this.flush();
    }
    return ev;
  }

  /**
   * Once every person is out, hurry the bots along. Set right after a step, so the snapshot
   * of that step already tells clients how fast the next one goes.
   */
  private pace(): void {
    const { phase, players } = this.world;
    if (phase !== Phase.Fight) return;
    let people = 0;
    let standing = 0;
    let bots = 0;
    for (const s of this.seats) {
      const alive = players[s.slot]!.alive;
      if (s.bot) bots += alive;
      else {
        people++;
        standing += alive;
      }
    }
    // With one bot left the round is as good as over: let the last blow land at its own speed.
    this.world.ts = people > 0 && standing === 0 && bots > 1 ? FAST : 1;
  }

  /**
   * Keep every round on one stage. The sim always moves on, so rebuild the round it just set
   * up on the stage we want, with nothing but its public functions.
   */
  private pinStage(): void {
    const w = this.world;
    if (this.pin < 0 || w.level === this.pin || w.phase !== Phase.Intro) return;
    const { sim, random } = this.d;
    const fresh = sim.createWorld({ seed: Math.floor(random() * 2 ** 31), level: this.pin, target: w.target });
    for (const p of w.players) {
      if (!p.active) continue;
      sim.addPlayer(fresh, p.slot);
      const { wins, kills, deaths } = p;
      Object.assign(fresh.players[p.slot]!, { wins, kills, deaths, inv: 0 });
    }
    const { tick, phase, phaseT, round, winner, nextId } = w;
    sim.copyWorld(w, Object.assign(fresh, { tick, phase, phaseT, round, winner, nextId }));
  }

  private snapshot(): void {
    const { frame, outbox } = this;
    this.enc.capture(this.world, frame);
    writeEvents(this.wEvents.reset(), this.nextEvent, outbox, frame, this.world.tick);
    this.nextEvent += outbox.length;
    outbox.length = 0;
    this.wDelta.reset();
    this.wKey.reset();
    for (const s of this.seats) {
      if (s.peer < 0) continue;
      const body = s.needKey ? this.wKey : this.wDelta;
      if (body.n === 0) this.enc.write(body, s.needKey);
      const w = this.wOut.reset();
      s.head.key = s.needKey;
      writeHead(w, s.head, frame);
      w.bytes(this.wEvents.buf.subarray(0, this.wEvents.n));
      w.bytes(body.buf.subarray(0, body.n));
      this.sent.snapshots++;
      this.sent.bytes += w.n;
      if (s.needKey) this.sent.keys++;
      s.needKey = !this.d.send(s.peer, w.done());
      s.head.margin = NaN;
    }
  }

  // -------------------------------------------------------------- telling people

  info(): RoomInfo {
    const members: Member[] = this.seats.map((s) => ({
      name: s.profile.name,
      seal: s.profile.seal,
      slot: s.slot,
      bot: !!s.bot,
      skill: s.skill,
      ready: s.ready,
      connected: !!s.bot || s.peer >= 0,
      ping: s.ping,
    }));
    const info: RoomInfo = { code: this.code, host: this.host, members, settings: { ...this.settings } };
    if (this.startAt < Infinity) info.startsIn = Math.max(0, Math.ceil((this.startAt - this.d.now()) / 1000));
    return info;
  }

  card(): RoomCard {
    const { phase } = this.world;
    return {
      host: this.seats.find((s) => s.slot === this.host)?.profile.name ?? '',
      players: this.humans,
      max: MAX_PLAYERS,
      playing: phase !== Phase.Lobby && phase !== Phase.MatchEnd,
    };
  }

  private changed(): void {
    this.dirty = true;
  }

  /** Send the roster if it changed. Runs every tick; in-process play calls it after each action. */
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.broadcast({ t: 'room', room: this.info() });
  }

  private broadcast(m: ServerMsg): void {
    const s = JSON.stringify(m);
    for (const seat of this.seats) if (seat.peer >= 0) this.d.send(seat.peer, s);
  }

  private welcome(s: Seat): void {
    const m: ServerMsg = { t: 'welcome', slot: s.slot, token: s.token, room: this.info() };
    this.d.send(s.peer, JSON.stringify(m));
  }

  private refuse(peer: number, code: ErrorCode): void {
    this.d.send(peer, JSON.stringify(errorMsg(code)));
    this.d.drop(peer);
  }

  /** The room is going away; say so. */
  close(code: ErrorCode): void {
    for (const s of this.seats) if (s.peer >= 0) this.refuse(s.peer, code);
    this.seats.length = 0;
  }
}
