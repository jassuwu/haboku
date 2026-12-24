/**
 * World <-> bytes.
 *
 * Every number is quantised to an integer grid fine enough that re-simulating from it is
 * indistinguishable from the original, then written as the difference from what the receiver
 * would guess: the previous snapshot, with timers advanced and bodies moved along their
 * velocity. In flight that is a byte or two per moving thing, and still things are nearly free.
 *
 * The transport is ordered and reliable, so "the previous snapshot" is simply the last one
 * sent. A receiver without one (just joined, or skipped because its socket was clogged) gets
 * a key frame: the same encoding against an empty world.
 */
import { MAX_PLAYERS, TICK_RATE } from '../constants.ts';
import type { PaintSeg, Pickup, PlayerState, Projectile, World } from '../types.ts';
import type { Reader, Writer } from './bytes.ts';

const TAU = Math.PI * 2;
const ANG = 65536;

/** How the receiver guesses the next value. */
const Same = 0;
const Down = 1; // counts down one per tick, stops at 0
const Up = 2; //   counts up one per tick once started
const Angle = 3; // wraps
const Move = 4; //  integrates the field two places later

type Field<T> = readonly [key: keyof T & string, scale: number, guess: number];
const T = 256; // timers and other small floats

// Most frequently changing first: the change mask stops at the last changed field.
export const PLAYER_FIELDS: readonly Field<PlayerState>[] = [
  ['x', 4096, Move],
  ['y', 4096, Move],
  ['vx', 256, Same],
  ['vy', 256, Same],
  ['aim', ANG / TAU, Angle],
  ['buttons', 1, Same],
  ['airT', T, Up],

  ['groundT', T, Up],
  ['actT', T, Up],
  ['cool', T, Down],
  ['jumpBuf', T, Down],
  ['coyote', T, Down],
  ['lastHitT', T, Up],
  ['blockT', T, Up],

  ['onGround', 1, Same],
  ['groundStroke', 1, Same],
  ['wall', 1, Same],
  ['facing', 1, Same],
  ['act', 1, Same],
  ['actN', 1, Same],
  ['actDur', T, Same],

  ['guard', 4096, Same],
  ['charge', 4096, Same],
  ['ammo', T, Same],
  ['hp', T, Same],
  ['freeze', T, Down],
  ['stun', T, Down],
  ['tumble', T, Down],

  ['burn', T, Down],
  ['inv', T, Down],
  ['weapon', 1, Same],
  ['lastHitBy', 1, Same],
  ['burnBy', 1, Same],
  ['alive', 1, Same],
  ['active', 1, Same],

  ['wins', 1, Same],
  ['kills', 1, Same],
  ['deaths', 1, Same],
];

export const PROJECTILE_FIELDS: readonly Field<Projectile>[] = [
  ['x', 256, Move],
  ['y', 256, Move],
  ['vx', 256, Same],
  ['vy', 256, Same],
  ['life', T, Down],
  ['age', T, Up],
  ['a', 1024, Same],
  ['b', T, Same],
  ['hit', 1, Same],
  ['stuck', 1, Same],
  ['kind', 1, Same],
  ['owner', 1, Same],
];

export const PICKUP_FIELDS: readonly Field<Pickup>[] = [
  ['x', 256, Move],
  ['y', 256, Move],
  ['vx', 256, Same],
  ['vy', 256, Same],
  ['rot', 1024, Same],
  ['life', T, Down],
  ['onGround', 1, Same],
  ['weapon', 1, Same],
  ['ammo', T, Same],
];

export const PAINT_FIELDS: readonly Field<PaintSeg>[] = [
  ['life', T, Down],
  ['x1', 256, Same],
  ['y1', 256, Same],
  ['x2', 256, Same],
  ['y2', 256, Same],
  ['r', 256, Same],
  ['owner', 1, Same],
];

export const WORLD_FIELDS: readonly Field<World>[] = [
  ['tick', 1, Same],
  ['phaseT', T, Up],
  ['levelT', T, Up],
  ['dropIn', T, Down],
  ['rng', 1, Same],
  ['nextId', 1, Same],
  ['ts', 65536, Same],
  ['phase', 1, Same],
  ['round', 1, Same],
  ['level', 1, Same],
  ['target', 1, Same],
  ['winner', 1, Same],
];

/** Sanity caps for decoding, far above anything the game produces. */
const MAX_THINGS = 2000;
const MAX_HZ = 64;
const MAX_CHUNKS_WIRE = 1024;
/** Quantised values stay well inside exact integer range, deltas included. */
const LIMIT = 2 ** 40;

interface Things {
  n: number;
  ids: Float64Array;
  q: Float64Array;
  stride: number;
}

/** A world on the integer grid. */
interface Frame {
  frame: number;
  world: Float64Array;
  players: Float64Array;
  projectiles: Things;
  pickups: Things;
  paint: Things;
  hz: Float64Array;
  hzN: number;
  chunks: Uint8Array;
  chunkN: number;
}

const things = (stride: number): Things => ({ n: 0, ids: new Float64Array(32), q: new Float64Array(32 * stride), stride });
const makeFrame = (): Frame => ({
  frame: 0,
  world: new Float64Array(WORLD_FIELDS.length),
  players: new Float64Array(MAX_PLAYERS * PLAYER_FIELDS.length),
  projectiles: things(PROJECTILE_FIELDS.length),
  pickups: things(PICKUP_FIELDS.length),
  paint: things(PAINT_FIELDS.length),
  hz: new Float64Array(MAX_HZ),
  hzN: 0,
  chunks: new Uint8Array(MAX_CHUNKS_WIRE),
  chunkN: 0,
});
const EMPTY = makeFrame();

function grow(t: Things, n: number): void {
  if (n <= t.ids.length) return;
  const cap = Math.max(n, t.ids.length * 2);
  const ids = new Float64Array(cap);
  ids.set(t.ids);
  const q = new Float64Array(cap * t.stride);
  q.set(t.q);
  t.ids = ids;
  t.q = q;
}

function quant(v: number, scale: number, guess: number): number {
  if (!(v > -1e300 && v < 1e300)) return 0; // NaN, Infinity
  const q = Math.round(v * scale);
  if (guess === Angle) return ((q % ANG) + ANG) % ANG;
  return q > LIMIT ? LIMIT : q < -LIMIT ? -LIMIT : q + 0;
}
function unquant(q: number, scale: number, guess: number): number {
  return guess === Angle ? (q >= ANG / 2 ? q - ANG : q) / scale : q / scale;
}
/** Angles survive the wire bit for bit if they are put on the grid first. Inputs are. */
export const gridAngle = (a: number): number => unquant(quant(a, ANG / TAU, Angle), ANG / TAU, Angle);
export const angleToWire = (a: number): number => quant(a, ANG / TAU, Angle);
export const angleFromWire = (q: number): number => unquant(q, ANG / TAU, Angle);

function load<R>(fields: readonly Field<R>[], src: R, q: Float64Array, at: number): void {
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]!;
    q[at + i] = quant(src[f[0]] as number, f[1], f[2]);
  }
}
function store<R>(fields: readonly Field<R>[], dst: R, q: Float64Array, at: number): void {
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]!;
    (dst as Record<string, number>)[f[0]] = unquant(q[at + i]!, f[1], f[2]);
  }
}

/** Both ends run exactly this, on exactly the same integers. */
function guess<R>(fields: readonly Field<R>[], b: Float64Array, bi: number, i: number, dt: number): number {
  const v = b[bi + i]!;
  const f = fields[i]!;
  switch (f[2]) {
    case Down:
      return v > 0 ? Math.max(0, v - f[1] * dt) : v;
    case Up:
      return v > 0 ? v + f[1] * dt : v;
    case Move:
      return v + Math.round((b[bi + i + 2]! * (f[1] / fields[i + 2]![1]) * dt) / TICK_RATE);
    default:
      return v;
  }
}

const diff = new Float64Array(64);

function writeRecord<R>(w: Writer, fields: readonly Field<R>[], q: Float64Array, at: number, b: Float64Array, bi: number, dt: number): void {
  let last = -1;
  for (let i = 0; i < fields.length; i++) {
    let d = q[at + i]! - (bi < 0 ? 0 : guess(fields, b, bi, i, dt));
    if (fields[i]![2] === Angle) d = ((d + ANG * 1.5) % ANG) - ANG / 2;
    diff[i] = d;
    if (d !== 0) last = i;
  }
  for (let g = 0; g === 0 || g <= last; g += 7) {
    let m = g + 7 <= last ? 128 : 0;
    for (let i = 0; i < 7 && g + i <= last; i++) if (diff[g + i] !== 0) m |= 1 << i;
    w.u8(m);
  }
  for (let i = 0; i <= last; i++) if (diff[i] !== 0) w.zz(diff[i]!);
}

function readRecord<R>(r: Reader, fields: readonly Field<R>[], q: Float64Array, at: number, b: Float64Array, bi: number, dt: number): void {
  diff.fill(0, 0, fields.length);
  for (let g = 0; ; g += 7) {
    const m = r.u8();
    for (let i = 0; i < 7; i++) {
      if (!(m & (1 << i))) continue;
      if (g + i >= fields.length) throw new RangeError('bad mask');
      diff[g + i] = 1;
    }
    if (m < 128) break;
    if (g + 7 >= fields.length) throw new RangeError('bad mask');
  }
  for (let i = 0; i < fields.length; i++) {
    let v = (bi < 0 ? 0 : guess(fields, b, bi, i, dt)) + (diff[i] ? r.zz() : 0);
    if (fields[i]![2] === Angle) v = ((v % ANG) + ANG) % ANG;
    q[at + i] = v;
  }
}

/** Index of `id` in t, trying the likely spot first. */
function find(t: Things, id: number, hint: number): number {
  for (let i = hint; i < t.n; i++) if (t.ids[i] === id) return i;
  for (let i = Math.min(hint, t.n) - 1; i >= 0; i--) if (t.ids[i] === id) return i;
  return -1;
}

function loadThings<R extends { id: number }>(fields: readonly Field<R>[], list: readonly R[], t: Things): void {
  grow(t, list.length);
  t.n = list.length;
  for (let i = 0; i < list.length; i++) {
    t.ids[i] = list[i]!.id;
    load(fields, list[i]!, t.q, i * t.stride);
  }
}
function writeThings<R>(w: Writer, fields: readonly Field<R>[], t: Things, b: Things, dt: number): void {
  w.uv(t.n);
  let prev = 0;
  let hint = 0;
  for (let i = 0; i < t.n; i++) {
    const id = t.ids[i]!;
    w.zz(id - prev);
    prev = id;
    const j = find(b, id, hint);
    if (j >= 0) hint = j + 1;
    writeRecord(w, fields, t.q, i * t.stride, b.q, j < 0 ? -1 : j * b.stride, dt);
  }
}
function readThings<R>(r: Reader, fields: readonly Field<R>[], t: Things, b: Things, dt: number): void {
  const n = r.count(MAX_THINGS);
  grow(t, n);
  t.n = n;
  let prev = 0;
  let hint = 0;
  for (let i = 0; i < n; i++) {
    const id = (prev += r.zz());
    t.ids[i] = id;
    const j = find(b, id, hint);
    if (j >= 0) hint = j + 1;
    readRecord(r, fields, t.q, i * t.stride, b.q, j < 0 ? -1 : j * b.stride, dt);
  }
}
function storeThings<R extends { id: number }>(fields: readonly Field<R>[], t: Things, list: R[], pool: R[]): void {
  while (list.length > t.n) pool.push(list.pop()!);
  while (list.length < t.n) list.push(pool.pop() ?? ({} as R));
  for (let i = 0; i < t.n; i++) {
    list[i]!.id = t.ids[i]!;
    store(fields, list[i]!, t.q, i * t.stride);
  }
}

const ChunksSame = 0;
const ChunksSparse = 1;
const ChunksRuns = 2;

function writeChunks(w: Writer, f: Frame, b: Frame): void {
  let changed = 0;
  if (f.chunkN === b.chunkN) {
    for (let i = 0; i < f.chunkN; i++) if (f.chunks[i] !== b.chunks[i]) changed++;
    if (!changed) return w.u8(ChunksSame);
    if (changed < 24) {
      w.u8(ChunksSparse);
      w.uv(changed);
      let prev = 0;
      for (let i = 0; i < f.chunkN; i++) {
        if (f.chunks[i] === b.chunks[i]) continue;
        w.uv(i - prev);
        w.u8(f.chunks[i]!);
        prev = i;
      }
      return;
    }
  }
  w.u8(ChunksRuns);
  w.uv(f.chunkN);
  for (let i = 0; i < f.chunkN; ) {
    const v = f.chunks[i]!;
    let n = 1;
    while (i + n < f.chunkN && f.chunks[i + n] === v) n++;
    w.u8(v);
    w.uv(n);
    i += n;
  }
}
function readChunks(r: Reader, f: Frame, b: Frame): void {
  const mode = r.u8();
  if (mode === ChunksRuns) {
    f.chunkN = r.count(MAX_CHUNKS_WIRE);
    for (let i = 0; i < f.chunkN; ) {
      const v = r.u8();
      const n = r.count(f.chunkN - i);
      if (n === 0) throw new RangeError('empty run');
      f.chunks.fill(v, i, i + n);
      i += n;
    }
    return;
  }
  f.chunkN = b.chunkN;
  f.chunks.set(b.chunks.subarray(0, b.chunkN));
  if (mode === ChunksSparse) {
    const n = r.count(f.chunkN);
    let at = 0;
    for (let k = 0; k < n; k++) {
      at += r.uv();
      if (at >= f.chunkN) throw new RangeError('bad chunk');
      f.chunks[at] = r.u8();
    }
  } else if (mode !== ChunksSame) throw new RangeError('bad chunk mode');
}

/** One per room. capture() once per snapshot, then write() a delta and / or a key. */
export class SnapshotEncoder {
  private cur = makeFrame();
  private prev = makeFrame();

  capture(world: World, frame: number): void {
    const f = this.prev;
    this.prev = this.cur;
    this.cur = f;
    f.frame = frame;
    load(WORLD_FIELDS, world, f.world, 0);
    for (let i = 0; i < MAX_PLAYERS; i++) load(PLAYER_FIELDS, world.players[i]!, f.players, i * PLAYER_FIELDS.length);
    loadThings(PROJECTILE_FIELDS, world.projectiles, f.projectiles);
    loadThings(PICKUP_FIELDS, world.pickups, f.pickups);
    loadThings(PAINT_FIELDS, world.paint, f.paint);
    f.hzN = Math.min(MAX_HZ, world.hz.length);
    for (let i = 0; i < f.hzN; i++) f.hz[i] = quant(world.hz[i]!, 1024, Same);
    f.chunkN = Math.min(MAX_CHUNKS_WIRE, world.chunks.length);
    f.chunks.set(world.chunks.subarray(0, f.chunkN));
  }

  write(w: Writer, key: boolean): void {
    const f = this.cur;
    const b = key ? EMPTY : this.prev;
    const dt = key ? 0 : f.frame - b.frame;
    writeRecord(w, WORLD_FIELDS, f.world, 0, b.world, key ? -1 : 0, dt);
    const n = PLAYER_FIELDS.length;
    for (let i = 0; i < MAX_PLAYERS; i++) writeRecord(w, PLAYER_FIELDS, f.players, i * n, b.players, key ? -1 : i * n, dt);
    writeThings(w, PROJECTILE_FIELDS, f.projectiles, b.projectiles, dt);
    writeThings(w, PICKUP_FIELDS, f.pickups, b.pickups, dt);
    writeThings(w, PAINT_FIELDS, f.paint, b.paint, dt);
    w.uv(f.hzN);
    let m = 0;
    for (let i = 0; i < f.hzN && i < 16; i++) if (f.hz[i] !== (i < b.hzN ? b.hz[i] : 0)) m |= 1 << i;
    w.uv(m);
    for (let i = 0; i < f.hzN; i++) if (i >= 16 || m & (1 << i)) w.zz(f.hz[i]! - (i < b.hzN ? b.hz[i]! : 0));
    writeChunks(w, f, b);
  }
}

export class SnapshotDecoder {
  /** The last decoded world. Overwritten in place by the next read(). */
  readonly world: World;
  private cur = makeFrame();
  private prev = makeFrame();
  private spare = { projectiles: [] as Projectile[], pickups: [] as Pickup[], paint: [] as PaintSeg[] };
  private ready = false;

  constructor() {
    const w = { players: [], projectiles: [], pickups: [], paint: [], chunks: new Uint8Array(0), hz: [] } as unknown as World;
    for (let slot = 0; slot < MAX_PLAYERS; slot++) w.players.push({ slot } as PlayerState);
    this.world = w;
  }

  /** Throws on anything malformed; the caller should then ask for a fresh start. */
  read(r: Reader, frame: number, key: boolean): World {
    if (!key && !this.ready) throw new RangeError('delta without a key');
    this.ready = false;
    const b = key ? EMPTY : this.cur;
    const f = this.prev;
    f.frame = frame;
    const dt = key ? 0 : frame - b.frame;
    readRecord(r, WORLD_FIELDS, f.world, 0, b.world, key ? -1 : 0, dt);
    const n = PLAYER_FIELDS.length;
    for (let i = 0; i < MAX_PLAYERS; i++) readRecord(r, PLAYER_FIELDS, f.players, i * n, b.players, key ? -1 : i * n, dt);
    readThings(r, PROJECTILE_FIELDS, f.projectiles, b.projectiles, dt);
    readThings(r, PICKUP_FIELDS, f.pickups, b.pickups, dt);
    readThings(r, PAINT_FIELDS, f.paint, b.paint, dt);
    f.hzN = r.count(MAX_HZ);
    const m = r.uv();
    for (let i = 0; i < f.hzN; i++) f.hz[i] = (i < b.hzN ? b.hz[i]! : 0) + (i >= 16 || m & (1 << i) ? r.zz() : 0);
    readChunks(r, f, b);
    this.prev = this.cur;
    this.cur = f;
    this.ready = true;
    return this.store(f);
  }

  private store(f: Frame): World {
    const w = this.world;
    store(WORLD_FIELDS, w, f.world, 0);
    for (let i = 0; i < MAX_PLAYERS; i++) store(PLAYER_FIELDS, w.players[i]!, f.players, i * PLAYER_FIELDS.length);
    storeThings(PROJECTILE_FIELDS, f.projectiles, w.projectiles, this.spare.projectiles);
    storeThings(PICKUP_FIELDS, f.pickups, w.pickups, this.spare.pickups);
    storeThings(PAINT_FIELDS, f.paint, w.paint, this.spare.paint);
    w.hz.length = f.hzN;
    for (let i = 0; i < f.hzN; i++) w.hz[i] = f.hz[i]! / 1024;
    if (w.chunks.length !== f.chunkN) w.chunks = new Uint8Array(f.chunkN);
    w.chunks.set(f.chunks.subarray(0, f.chunkN));
    return w;
  }
}
