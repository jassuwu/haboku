/**
 * What travels over the socket. Binary for the two things that happen all the time (inputs up,
 * snapshots down) and for pings, JSON for everything a human causes.
 */
import { TICK_RATE } from '../constants.ts';
import type { Profile, RoomInfo, RoomSettings, SimEvent } from '../types.ts';
import type { Reader, Writer } from './bytes.ts';
import { angleFromWire, angleToWire } from './snapshot.ts';

/** Bump on any change to this file, snapshot.ts or the meaning of a message. */
export const PROTOCOL = 3;

export const TICK_MS = 1000 / TICK_RATE;
/** Largest message a client may send. A long hello is ~400 bytes, a full input batch ~200. */
export const MAX_CLIENT_MESSAGE = 1024;

// ---------------------------------------------------------------- JSON

export type Hello = {
  t: 'hello';
  v: number;
  /** Fingerprint of the game rules, see version.ts. */
  build: string;
  mode: 'create' | 'join' | 'quick';
  profile: Profile;
  code?: string;
  /** From an earlier welcome: gives the same slot back within the grace period. */
  token?: string;
  settings?: Partial<RoomSettings>;
};

export type ClientMsg =
  | Hello
  | { t: 'ready'; v: boolean }
  | { t: 'start' }
  | { t: 'bot'; skill: number }
  | { t: 'kick'; slot: number }
  | { t: 'settings'; s: Partial<RoomSettings> }
  | { t: 'profile'; p: Profile }
  | { t: 'emote'; n: number }
  | { t: 'leave' };

export type ErrorCode = 'version' | 'noroom' | 'full' | 'busy' | 'kicked' | 'replaced' | 'bad' | 'closing';

export type ServerMsg =
  | { t: 'welcome'; slot: number; token: string; room: RoomInfo }
  | { t: 'room'; room: RoomInfo }
  | { t: 'emote'; slot: number; n: number }
  /** Final: the socket closes right after. `message` can be shown as is. */
  | { t: 'error'; code: ErrorCode; message: string };

export const ERRORS: Record<ErrorCode, string> = {
  version: 'HABOKU was updated while this tab was open. Refresh the page to play.',
  noroom: 'No room with that code. Check the letters, or open a new room.',
  full: 'That room already has six fighters. Ask them to make space, or open a new one.',
  busy: 'The server is full right now. Try again in a minute.',
  kicked: 'The host removed you from the room.',
  replaced: 'You opened this game in another tab.',
  bad: 'The connection got confused. Refresh the page and try again.',
  closing: 'The server is restarting. Try again in a few seconds.',
};
export const errorMsg = (code: ErrorCode): ServerMsg => ({ t: 'error', code, message: ERRORS[code] });

// ---------------------------------------------------------------- binary

export const MsgInput = 1;
export const MsgPing = 2;
export const MsgSnapshot = 3;
/** Number of a ping the server starts. The client's own count from 1. */
export const NUDGE = 0;

/** Inputs for consecutive frames starting at `first`. */
export interface InputBatch {
  first: number;
  n: number;
  buttons: Uint8Array;
  aim: Float64Array;
}
export const MAX_BATCH = 48;
export const makeBatch = (): InputBatch => ({ first: 0, n: 0, buttons: new Uint8Array(MAX_BATCH), aim: new Float64Array(MAX_BATCH) });

export function writeInputs(w: Writer, b: InputBatch): void {
  w.u8(MsgInput);
  w.uv(b.first);
  for (let i = 0; i < b.n; i++) {
    w.u8(b.buttons[i]!);
    w.u16(angleToWire(b.aim[i]!));
  }
}
/** After the type byte. The length says how many there are. */
export function readInputs(r: Reader, b: InputBatch): boolean {
  b.first = r.uv();
  const n = r.left / 3;
  if (!Number.isInteger(n) || n < 1 || n > MAX_BATCH || b.first > 1e9) return false;
  b.n = n;
  for (let i = 0; i < n; i++) {
    b.buttons[i] = r.u8() & 127;
    b.aim[i] = angleFromWire(r.u16());
  }
  return true;
}

/** The part of a snapshot that differs per receiver. */
export interface SnapshotHead {
  key: boolean;
  /** Inputs before this frame have reached the server. */
  ack: number;
  /** First frame of the least punctual input packet since the last snapshot... */
  timedFrame: number;
  /** ...and how many ticks before its deadline it arrived (negative = late). NaN = no packets. */
  margin: number;
}
const MARGIN_SCALE = 64;

/** `frame` is written relative, so the head stays 6 bytes or so. */
export function writeHead(w: Writer, h: SnapshotHead, frame: number): void {
  w.u8(MsgSnapshot);
  const timed = Number.isFinite(h.margin);
  w.u8((h.key ? 1 : 0) | (timed ? 2 : 0));
  w.uv(frame);
  w.zz(h.ack - frame);
  if (timed) {
    w.zz(h.timedFrame - frame);
    w.zz(Math.round(h.margin * MARGIN_SCALE));
  }
}
export function readHead(r: Reader, h: SnapshotHead): number {
  const flags = r.u8();
  const frame = r.uv();
  h.key = (flags & 1) !== 0;
  h.ack = frame + r.zz();
  h.margin = NaN;
  if (flags & 2) {
    h.timedFrame = frame + r.zz();
    h.margin = r.zz() / MARGIN_SCALE;
  }
  return frame;
}

/** An event with the frame whose world first shows it. */
export interface FrameEvent {
  frame: number;
  e: SimEvent;
}

const EV_KEYS = ['a', 'b', 'k', 'v', 'x', 'y', 'dx', 'dy'] as const;
const EV_SCALE = [1, 1, 1, 64, 8, 8, 128, 128] as const;

/** `firstId` numbers the first event; the rest follow. */
export function writeEvents(w: Writer, firstId: number, events: readonly FrameEvent[], frame: number, tick: number): void {
  w.uv(events.length);
  if (!events.length) return;
  w.uv(firstId);
  for (const { frame: f, e } of events) {
    w.u8(e.t);
    w.zz(frame - f);
    w.zz(tick - e.tick);
    let m = 0;
    for (let i = 0; i < 8; i++) if (wire(e, i) !== 0) m |= 1 << i;
    w.u8(m);
    for (let i = 0; i < 8; i++) if (m & (1 << i)) w.zz(wire(e, i));
  }
}
function wire(e: SimEvent, i: number): number {
  const v = e[EV_KEYS[i]!];
  return Number.isFinite(v) ? Math.round(v * EV_SCALE[i]!) + 0 : 0;
}
/** e.tick comes back relative; the caller adds the world's tick once it is known. */
export function readEvents(r: Reader, frame: number, out: FrameEvent[]): number {
  out.length = 0;
  const n = r.count(4000);
  if (!n) return 0;
  const first = r.uv();
  for (let k = 0; k < n; k++) {
    const t = r.u8();
    const f = frame - r.zz();
    const tick = -r.zz();
    const m = r.u8();
    const e: SimEvent = { t, tick, a: 0, b: 0, k: 0, v: 0, x: 0, y: 0, dx: 0, dy: 0 };
    for (let i = 0; i < 8; i++) if (m & (1 << i)) e[EV_KEYS[i]!] = r.zz() / EV_SCALE[i]!;
    out.push({ frame: f, e });
  }
  return first;
}

export const TARGETS = [3, 5, 7, 10] as const;
export const DEFAULT_SETTINGS: RoomSettings = { target: 5, isPublic: false };
export const EMOTE_COUNT = 4;

export function cleanSettings(raw: unknown): Partial<RoomSettings> {
  const o = (raw ?? {}) as Record<string, unknown>;
  const out: Partial<RoomSettings> = {};
  if ((TARGETS as readonly unknown[]).includes(o.target)) out.target = o.target as number;
  if (typeof o.isPublic === 'boolean') out.isPublic = o.isPublic;
  return out;
}
