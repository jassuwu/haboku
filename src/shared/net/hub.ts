/**
 * The front desk: takes strangers' messages, decides which room they belong to, and keeps
 * any one of them from ruining it for the rest. Transport-agnostic; the server feeds it.
 */
import type { MakeBot } from '../bot/api.ts';
import type { Sim } from '../sim/api.ts';
import { Phase } from '../types.ts';
import { makeCode, parseCode } from './code.ts';
import { makeBucket, take, type Bucket } from './limits.ts';
import { cleanSettings, errorMsg, PROTOCOL, type ErrorCode } from './protocol.ts';
import { Room, type RoomCard } from './room.ts';

export interface HubDeps {
  sim: Sim;
  makeBot: MakeBot;
  now(): number;
  random(): number;
  send(peer: number, data: string | Uint8Array<ArrayBuffer>): boolean;
  drop(peer: number): void;
  /** Fingerprint the client must match, see version.ts. */
  build: string;
  log?(msg: string): void;
  /** True while the machine has no room for more rooms. */
  full?(): boolean;
  limits?: Partial<Limits>;
}

export interface Limits {
  rooms: number;
  connections: number;
  perAddress: number;
}
export const LIMITS: Limits = { rooms: 200, connections: 1200, perAddress: 24 };

const HELLO_MS = 10_000;
/** A client sends one input message per tick; a stalled link delivers seconds of them at once. */
const BINARY_RATE = 150;
const BINARY_BURST = 900;
const JSON_RATE = 6;
const JSON_BURST = 24;

interface Conn {
  peer: number;
  address: string;
  room: Room | null;
  openedAt: number;
  json: Bucket;
  binary: Bucket;
  /** Told to go away; ignore whatever still arrives. */
  done: boolean;
}
interface Address {
  conns: number;
  creates: Bucket;
  joins: Bucket;
  /** Questions about rooms. As slow as joining, so it is no shortcut to guessing codes. */
  looks: Bucket;
  seen: number;
}

export class Hub {
  readonly rooms = new Map<string, Room>();
  private d: HubDeps;
  private limits: Limits;
  private conns = new Map<number, Conn>();
  private addresses = new Map<string, Address>();

  constructor(d: HubDeps) {
    this.limits = { ...LIMITS, ...d.limits };
    // A room hanging up on someone must also make the desk forget where they sat.
    this.d = {
      ...d,
      drop: (peer) => {
        const c = this.conns.get(peer);
        if (c) {
          c.done = true;
          c.room = null;
        }
        d.drop(peer);
      },
    };
  }

  get connections(): number {
    return this.conns.size;
  }
  get players(): number {
    let n = 0;
    for (const r of this.rooms.values()) n += r.online;
    return n;
  }
  /** Rooms a stranger could be put into, and how many people are in them. */
  publicRooms(): { rooms: number; players: number } {
    let rooms = 0;
    let players = 0;
    for (const r of this.rooms.values()) {
      if (!r.settings.isPublic || !r.online) continue;
      rooms++;
      players += r.online;
    }
    return { rooms, players };
  }

  /** What an invitation may say about a room before joining it. Null: no such room. */
  look(rawCode: string, address: string): RoomCard | 'busy' | null {
    const now = this.d.now();
    if (!take(this.caller(address, now).looks, now)) return 'busy';
    const code = parseCode(rawCode);
    const r = code ? this.rooms.get(code) : undefined;
    return r ? r.card() : null;
  }

  private caller(address: string, now: number): Address {
    let a = this.addresses.get(address);
    if (!a) this.addresses.set(address, (a = { conns: 0, creates: makeBucket(0.15, 8, now), joins: makeBucket(0.7, 30, now), looks: makeBucket(0.7, 30, now), seen: now }));
    a.seen = now;
    return a;
  }

  open(peer: number, address: string): void {
    const now = this.d.now();
    const a = this.caller(address, now);
    a.conns++;
    this.conns.set(peer, { peer, address, room: null, openedAt: now, json: makeBucket(JSON_RATE, JSON_BURST, now), binary: makeBucket(BINARY_RATE, BINARY_BURST, now), done: false });
    if (a.conns > this.limits.perAddress || this.conns.size > this.limits.connections) this.refuse(peer, 'busy');
  }

  closed(peer: number): void {
    const c = this.conns.get(peer);
    if (!c) return;
    this.conns.delete(peer);
    const a = this.addresses.get(c.address);
    if (a) {
      a.conns--;
      a.seen = this.d.now();
    }
    c.room?.disconnect(peer);
  }

  message(peer: number, data: string | Uint8Array): void {
    const c = this.conns.get(peer);
    if (!c || c.done) return;
    const now = this.d.now();
    if (typeof data !== 'string') {
      // Nothing binary makes sense before a seat, and nobody gets to stream it at us for free.
      if (!c.room) return this.refuse(peer, 'bad');
      if (!take(c.binary, now) || !c.room.binary(peer, data)) this.refuse(peer, 'bad');
      return;
    }
    // Spamming menu buttons is rude, not hostile: drop the excess. A flood ends the call.
    if (!take(c.json, now)) {
      if ((c.json.tokens -= 0.25) < -10) this.refuse(peer, 'bad');
      return;
    }
    let m: unknown;
    try {
      m = JSON.parse(data);
    } catch {
      return this.refuse(peer, 'bad');
    }
    if (typeof m !== 'object' || m === null || Array.isArray(m)) return this.refuse(peer, 'bad');
    const msg = m as Record<string, unknown>;
    if (c.room) {
      c.room.control(peer, msg);
      if (msg.t === 'leave') this.d.drop(peer);
    } else if (msg.t === 'hello') this.hello(c, msg);
    else this.refuse(peer, 'bad');
  }

  /** Something arrived that means nothing but costs something. */
  noise(peer: number): void {
    const c = this.conns.get(peer);
    if (c && !c.done && !take(c.binary, this.d.now())) this.refuse(peer, 'bad');
  }

  private hello(c: Conn, m: Record<string, unknown>): void {
    if (m.v !== PROTOCOL || m.build !== this.d.build) return this.refuse(c.peer, 'version');
    const a = this.addresses.get(c.address)!;
    const now = this.d.now();
    if (!take(a.joins, now)) return this.refuse(c.peer, 'busy');
    let room: Room | undefined;
    if (m.mode === 'join') {
      const code = parseCode(m.code);
      room = code ? this.rooms.get(code) : undefined;
      if (!room) return this.refuse(c.peer, 'noroom');
    } else if (m.mode === 'quick') {
      room = this.pickPublic();
    } else if (m.mode !== 'create') return this.refuse(c.peer, 'bad');

    if (!room) {
      if (this.rooms.size >= this.limits.rooms || this.d.full?.() || !take(a.creates, now)) return this.refuse(c.peer, 'busy');
      const settings = m.mode === 'quick' ? { isPublic: true } : cleanSettings(m.settings);
      const code = makeCode(this.d.random, (x) => this.rooms.has(x));
      room = new Room({ code, settings }, this.d);
      this.rooms.set(code, room);
    }
    const err = room.join(c.peer, { profile: m.profile, token: m.token }, c.address);
    if (err) return this.refuse(c.peer, err);
    c.room = room;
  }

  /** Fullest room first: a crowd is more fun than an empty hall, and lobbies beat waiting for a round. */
  private pickPublic(): Room | undefined {
    let best: Room | undefined;
    let score = -1;
    for (const r of this.rooms.values()) {
      if (!r.open) continue;
      const s = r.online + (r.world.phase === Phase.Lobby || r.world.phase === Phase.MatchEnd ? 10 : 0);
      if (s > score) {
        score = s;
        best = r;
      }
    }
    return best;
  }

  /** One tick of every room. */
  tick(): void {
    for (const [code, room] of this.rooms) {
      try {
        room.tick();
      } catch (err) {
        // One broken world must not stop the others.
        this.d.log?.(`room ${code} crashed: ${err instanceof Error ? err.stack : String(err)}`);
        room.close('bad');
        this.rooms.delete(code);
        continue;
      }
      if (room.dead) this.rooms.delete(code);
    }
  }

  /** Every few seconds, rooms or not: sockets that never spoke, addresses not seen for a while. */
  sweep(): void {
    const now = this.d.now();
    for (const c of this.conns.values()) if (!c.room && !c.done && now - c.openedAt > HELLO_MS) this.refuse(c.peer, 'bad');
    // After a minute every allowance has filled up again, so there is nothing left to remember.
    for (const [k, a] of this.addresses) if (a.conns <= 0 && now - a.seen > 60_000) this.addresses.delete(k);
  }

  /** Shutting down. */
  closeAll(): void {
    for (const r of this.rooms.values()) r.close('closing');
    this.rooms.clear();
  }

  private refuse(peer: number, code: ErrorCode): void {
    // Hanging up makes us forget where they sat, so free the seat first or it stays taken for good.
    this.conns.get(peer)?.room?.leave(peer);
    this.d.send(peer, JSON.stringify(errorMsg(code)));
    this.d.drop(peer);
  }
}
