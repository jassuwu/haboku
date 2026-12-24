/**
 * The world as drawn: between two ticks, with corrections still fading, and without anything
 * the server might yet deny (deaths, phases, other people's holes in the stage).
 */
import { MAX_PLAYERS } from '../../shared/constants.ts';
import { P, type PaintSeg, type Pickup, type Projectile, type World } from '../../shared/types.ts';

const TAU = Math.PI * 2;
/** Corrections shrink to a tenth in this many ms. */
const BLEND_MS = 100;
/** Further than this is a teleport, not a correction. */
const SNAP = 250;

/** Shortest signed turn from a to b. */
export const turn = (a: number, b: number): number => {
  const d = (b - a) % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
};
const wrap = (a: number): number => (a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a);

interface Off {
  x: number;
  y: number;
  seen: number;
}

/** Truth to hold unconfirmed predictions against. */
export interface Confirmed {
  world: World;
  /** Ticks predicted beyond it. */
  lead: number;
  /** Chunks already shown breaking. */
  broken: Uint8Array;
}

export class View {
  readonly world: World;
  /** Local slot, -1 when watching. */
  me = -1;
  /** Aim straight from the mouse, for the local fighter; NaN to use the simulated one. */
  liveAim = NaN;

  private spare = { projectiles: [] as Projectile[], pickups: [] as Pickup[], paint: [] as PaintSeg[] };
  private px = new Float64Array(MAX_PLAYERS);
  private py = new Float64Array(MAX_PLAYERS);
  private pa = new Float64Array(MAX_PLAYERS);
  /** Where each fighter was last drawn. */
  private lx = new Float64Array(MAX_PLAYERS);
  private ly = new Float64Array(MAX_PLAYERS);
  private things = new Map<number, Off>();
  /** Where bombs were last drawn, to keep them on screen until their blast is confirmed. */
  private bombs = new Map<number, Off>();
  private stamp = 0;

  constructor(like: World, clone: (w: World) => World) {
    this.world = clone(like);
  }

  /** Drop all fading corrections. */
  settle(): void {
    this.px.fill(0);
    this.py.fill(0);
    this.pa.fill(0);
    this.things.clear();
    this.bombs.clear();
  }

  /**
   * The past was rewritten: prev/cur now hold the corrected ticks. Whatever is on screen
   * right now stays put, and the difference becomes an offset that fades.
   */
  correct(prev: World, cur: World, alpha: number): void {
    const v = this.world;
    if (v.round !== cur.round || v.level !== cur.level) return this.settle();
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = cur.players[i]!;
      const s = v.players[i]!;
      // What counts is whether it is on screen: a death we only expect is still drawn standing.
      if (!p.active || !s.alive) {
        this.px[i] = this.py[i] = this.pa[i] = 0;
        continue;
      }
      const o = prev.players[i]!;
      const q = o.alive === p.alive && near(o, p) ? o : p;
      const dx = s.x - (q.x + (p.x - q.x) * alpha);
      const dy = s.y - (q.y + (p.y - q.y) * alpha);
      const far = dx * dx + dy * dy > SNAP * SNAP;
      this.px[i] = far ? 0 : dx;
      this.py[i] = far ? 0 : dy;
      this.pa[i] = far || i === this.me ? 0 : turn(wrap(q.aim + turn(q.aim, p.aim) * alpha), s.aim);
    }
    this.stamp++;
    for (const p of cur.projectiles) {
      if (p.stuck >= 0) continue;
      const s = byId(v.projectiles, p.id, 0);
      if (!s || s.kind !== p.kind || s.stuck >= 0) continue;
      const q = byId(prev.projectiles, p.id, 0) ?? p;
      const dx = s.x - (q.x + (p.x - q.x) * alpha);
      const dy = s.y - (q.y + (p.y - q.y) * alpha);
      const d = dx * dx + dy * dy;
      if (d > SNAP * SNAP || d < 0.01) continue;
      const o = this.things.get(p.id);
      if (o) {
        o.x = dx;
        o.y = dy;
        o.seen = this.stamp;
      } else this.things.set(p.id, { x: dx, y: dy, seen: this.stamp });
    }
    for (const [id, o] of this.things) if (o.seen !== this.stamp) this.things.delete(id);
  }

  /** alpha: 0 = prev, 1 = cur. dt: real ms since the last build, for fading. */
  build(prev: World, cur: World, alpha: number, dt: number, truth: Confirmed | null): World {
    const v = this.world;
    const fade = Math.pow(0.1, dt / BLEND_MS);
    const same = prev.round === cur.round && prev.level === cur.level;
    const mix = (a: number, b: number) => a + (b - a) * alpha;

    v.tick = cur.tick;
    v.rng = cur.rng;
    v.phase = cur.phase;
    v.phaseT = same && prev.phase === cur.phase && cur.phaseT >= prev.phaseT ? mix(prev.phaseT, cur.phaseT) : cur.phaseT;
    v.ts = cur.ts;
    v.level = cur.level;
    v.levelT = same && cur.levelT >= prev.levelT ? mix(prev.levelT, cur.levelT) : cur.levelT;
    v.round = cur.round;
    v.target = cur.target;
    v.winner = cur.winner;
    v.dropIn = cur.dropIn;
    v.nextId = cur.nextId;
    v.hz.length = cur.hz.length;
    for (let i = 0; i < cur.hz.length; i++) v.hz[i] = cur.hz[i]!;
    // hz[0] is the surface of the ink sea wherever there is one.
    if (same && prev.hz.length && Math.abs(cur.hz[0]! - prev.hz[0]!) < 20) v.hz[0] = mix(prev.hz[0]!, cur.hz[0]!);

    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = cur.players[i]!;
      const o = v.players[i]!;
      const q = prev.players[i]!;
      Object.assign(o, p);
      this.px[i]! *= fade;
      this.py[i]! *= fade;
      this.pa[i]! *= fade;
      if (!p.active) continue;
      if (same && q.active && q.alive === p.alive && near(q, p)) {
        o.x = mix(q.x, p.x);
        o.y = mix(q.y, p.y);
        o.aim = wrap(q.aim + turn(q.aim, p.aim) * alpha);
        o.actT = ramp(q.actT, p.actT, alpha);
        o.airT = ramp(q.airT, p.airT, alpha);
        o.groundT = ramp(q.groundT, p.groundT, alpha);
        o.blockT = ramp(q.blockT, p.blockT, alpha);
        if (p.charge > q.charge) o.charge = mix(q.charge, p.charge);
      }
      o.x += this.px[i]!;
      o.y += this.py[i]!;
      o.aim = wrap(o.aim + this.pa[i]!);
    }

    fit(v.projectiles, cur.projectiles.length, this.spare.projectiles);
    for (let i = 0, j = 0; i < cur.projectiles.length; i++) {
      const p = cur.projectiles[i]!;
      const o = Object.assign(v.projectiles[i]!, p);
      const q = same ? byId(prev.projectiles, p.id, j) : undefined;
      if (q) {
        j++;
        if (q.stuck === p.stuck && near(q, p)) {
          o.x = mix(q.x, p.x);
          o.y = mix(q.y, p.y);
          if (p.kind === P.Dragon) o.a = wrap(q.a + turn(q.a, p.a) * alpha);
        }
      }
      if (p.stuck >= 0) continue;
      const c = this.things.get(p.id);
      if (c) {
        c.x *= fade;
        c.y *= fade;
        o.x += c.x;
        o.y += c.y;
      }
    }

    fit(v.pickups, cur.pickups.length, this.spare.pickups);
    for (let i = 0, j = 0; i < cur.pickups.length; i++) {
      const p = cur.pickups[i]!;
      const o = Object.assign(v.pickups[i]!, p);
      const q = same ? byId(prev.pickups, p.id, j) : undefined;
      if (!q) continue;
      j++;
      o.x = mix(q.x, p.x);
      o.y = mix(q.y, p.y);
      o.rot = mix(q.rot, p.rot);
    }

    fit(v.paint, cur.paint.length, this.spare.paint);
    for (let i = 0; i < cur.paint.length; i++) Object.assign(v.paint[i]!, cur.paint[i]!);

    if (v.chunks.length !== cur.chunks.length) v.chunks = new Uint8Array(cur.chunks.length);
    v.chunks.set(cur.chunks);

    if (this.me >= 0 && Number.isFinite(this.liveAim)) v.players[this.me]!.aim = this.liveAim;
    if (truth) this.withhold(cur, truth);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.lx[i] = v.players[i]!.x;
      this.ly[i] = v.players[i]!.y;
    }
    return v;
  }

  private withhold(cur: World, { world: t, lead, broken }: Confirmed): void {
    const v = this.world;
    if (cur.phase !== t.phase) {
      v.phase = t.phase;
      v.phaseT = t.phaseT + lead;
      v.ts = t.ts;
      v.winner = t.winner;
    }
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const o = v.players[i]!;
      const p = t.players[i]!;
      // A death we only expect: hang on to the last moment, even past an equally imaginary respawn.
      if (p.alive && (!o.alive || o.deaths > p.deaths)) {
        if (o.alive) {
          o.x = this.lx[i]!;
          o.y = this.ly[i]!;
        }
        o.hp = Math.max(1, Math.min(o.hp, p.hp));
      }
      o.alive = p.alive;
      o.wins = p.wins;
      o.kills = p.kills;
      o.deaths = p.deaths;
    }
    if (t.level !== cur.level || t.chunks.length !== cur.chunks.length) return;
    for (let i = 0; i < cur.chunks.length; i++) if (!cur.chunks[i] && t.chunks[i] && !broken[i]) v.chunks[i] = t.chunks[i]!;

    // Someone else's bomb that we think went off stays until we know.
    this.stamp++;
    for (const b of t.projectiles) {
      if (b.kind !== P.Bomb || b.owner === this.me) continue;
      let at = this.bombs.get(b.id);
      const drawn = byId(v.projectiles, b.id, 0);
      if (drawn) {
        if (!at) this.bombs.set(b.id, (at = { x: 0, y: 0, seen: 0 }));
        at.x = drawn.x;
        at.y = drawn.y;
      } else if (at) {
        const o = Object.assign(this.spare.projectiles.pop() ?? ({} as Projectile), b);
        o.x = at.x;
        o.y = at.y;
        v.projectiles.push(o);
      }
      if (at) at.seen = this.stamp;
    }
    for (const [id, o] of this.bombs) if (o.seen !== this.stamp) this.bombs.delete(id);
  }
}

const near = (a: { x: number; y: number }, b: { x: number; y: number }): boolean => Math.abs(a.x - b.x) < SNAP && Math.abs(a.y - b.y) < SNAP;
/** Timers interpolate while they count up, at any speed the world runs at, and never across a reset. */
const ramp = (a: number, b: number, k: number): number => (b > a && b - a < 2.5 ? a + (b - a) * k : b);

function byId<T extends { id: number }>(list: readonly T[], id: number, hint: number): T | undefined {
  if (list[hint]?.id === id) return list[hint];
  for (const t of list) if (t.id === id) return t;
  return undefined;
}
function fit<T>(list: T[], n: number, spare: T[]): void {
  while (list.length > n) spare.push(list.pop()!);
  while (list.length < n) list.push(spare.pop() ?? ({} as T));
}
