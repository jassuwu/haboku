/**
 * Where can a fighter actually get to? Floods out from the spawns in the real sim, trying a fixed set
 * of moves from every piece of ground it finds.
 */
import { LEVELS, type LevelDef } from '../src/shared/levels/index.ts';
import { stoodOn } from '../src/shared/sim/move.ts';
import { addPlayer, cloneWorld, copyWorld, createWorld, step } from '../src/shared/sim/index.ts';
import { placePlayer } from '../src/shared/sim/world.ts';
import { Btn, Ev, Mat, Phase, type Input, type PlayerState, type SimEvent, type World } from '../src/shared/types.ts';

const { Left, Right, Jump, Down } = Btn;

/** Buttons at tick t, given the fighter. */
type Move = (t: number, p: PlayerState) => number;
const pulse = (p: PlayerState): number => ((p.buttons & Jump) && p.vy >= 0 ? 0 : Jump);
/** Hold down until the feet are through. */
const dropping = (t: number, p: PlayerState): boolean => t < 18 && (p.onGround === 1 || p.airT < 3);
const MOVES: { n: number; f: Move }[] = [];
for (const d of [Left, Right]) {
  const back = d === Left ? Right : Left;
  MOVES.push({ n: 130, f: () => d });
  MOVES.push({ n: 110, f: (t) => d | (t < 26 ? Jump : 0) });
  MOVES.push({ n: 110, f: (t) => (t < 26 ? Jump : 0) | (t > 12 ? d : 0) });
  MOVES.push({ n: 150, f: (t) => (t < 14 ? d : t < 40 ? d | Jump : d) });
  // Climb: lean on the wall and jump off it, over and over.
  MOVES.push({ n: 260, f: (_, p) => d | (p.onGround || p.wall ? pulse(p) : p.vy < 0 ? Jump : 0) });
  // Zig-zag between two walls.
  MOVES.push({ n: 260, f: (_, p) => (p.wall ? (p.wall < 0 ? Right : Left) | pulse(p) : p.onGround ? d | pulse(p) : (p.vx < 0 ? Left : Right) | Jump) });
  MOVES.push({ n: 120, f: (t, p) => (dropping(t, p) ? Down : t < 34 ? 0 : d) });
  // Over the edge and back in underneath.
  MOVES.push({ n: 130, f: (t, p) => (p.airT > 14 && !p.onGround ? back : d) | (p.wall ? pulse(p) : 0) });
}
MOVES.push({ n: 80, f: (t) => (t < 26 ? Jump : 0) });
MOVES.push({ n: 70, f: (t, p) => (dropping(t, p) ? Down : 0) });
/** Ride along with whatever moves, then jump at a different moment. */
for (const wait of [70, 160]) for (const d of [Left, Right]) MOVES.push({ n: wait + 90, f: (t) => (t < wait ? 0 : d | (t < wait + 26 ? Jump : 0)) });

export interface Reach {
  /** Chunks somebody can stand on, and of those the ones never reached. */
  ground: number[];
  missed: number[];
  /** Reached chunks from which no sequence of moves leads off the stage. */
  safe: number[];
  /** Reached chunks with no way back to where most of the stage is: one-way pits. */
  pits: number[];
  ticks: number;
}

export function explore(index: number): Reach {
  const l = LEVELS[index]!;
  const start = createWorld({ seed: 7, level: index });
  start.phase = Phase.Lobby;
  addPlayer(start, 0);
  const w = cloneWorld(start);
  const input: Input = { buttons: 0, aim: 0 };
  const inputs = [input];
  const out: SimEvent[] = [];
  const seen = new Map<number, World>();
  const queue: number[] = [];
  const edges = new Map<number, Set<number>>();
  const DEAD = -1;
  let ticks = 0;

  const run = (from: number | null, m: { n: number; f: Move }): void => {
    const p = w.players[0]!;
    for (let t = 0; t < m.n; t++) {
      input.buttons = m.f(t, p);
      p.hp = 100;
      p.burn = p.stun = p.tumble = 0;
      w.dropIn = 999;
      out.length = 0;
      step(w, inputs, out);
      ticks++;
      if (!p.alive) {
        if (from !== null) edges.get(from)!.add(DEAD);
        return;
      }
      let c = p.onGround ? stoodOn[0]! : -1;
      // Nobody stands on a drumskin: count the place where it was hit.
      for (const e of out) if (e.t === Ev.Bounce && e.b === 0) c = nearest(l, e.x, e.y);
      if (c < 0) continue;
      if (from !== null && c !== from) edges.get(from)!.add(c);
      if (!seen.has(c)) {
        const s = cloneWorld(w);
        // Unbroken stage, same moment: what has crumbled on the way is not part of the question.
        s.chunks.set(start.chunks);
        s.projectiles.length = 0;
        seen.set(c, s);
        edges.set(c, new Set());
        queue.push(c);
      }
    }
  };
  for (const [x, y] of l.spawns) {
    copyWorld(w, start);
    placePlayer(w, w.players[0]!, x, y);
    run(null, { n: 20, f: () => 0 });
  }
  const tried = new Set<number>();
  for (let i = 0; i < queue.length; i++) {
    // Forty units along the same stroke is the same place: try everything from every other chunk.
    const c = queue[i]!;
    const twin = [c - 1, c + 1].find((k) => tried.has(k) && strokeOf(l, k) === strokeOf(l, c));
    if (twin !== undefined) {
      edges.get(c)!.add(twin);
      continue;
    }
    tried.add(c);
    for (const m of MOVES) {
      copyWorld(w, seen.get(queue[i]!)!);
      run(queue[i]!, m);
    }
  }

  const ground = walkable(index);
  const doomed = new Set<number>([DEAD]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [c, to] of edges) if (!doomed.has(c)) for (const n of to) if (doomed.has(n)) { doomed.add(c); grew = true; break; }
  }
  const home = backTo(edges);
  return { ground, missed: ground.filter((c) => !seen.has(c)), safe: [...seen.keys()].filter((c) => !doomed.has(c)), pits: [...seen.keys()].filter((c) => !home.has(c)), ticks };
}

/** Everything that can get to the largest set of places which can all reach each other. */
function backTo(edges: Map<number, Set<number>>): Set<number> {
  const back = new Map<number, number[]>();
  for (const [c, to] of edges) for (const n of to) back.set(n, [...(back.get(n) ?? []), c]);
  const flood = (from: number, next: (c: number) => Iterable<number>): Set<number> => {
    const got = new Set([from]);
    for (const c of got) for (const n of next(c)) if (edges.has(n)) got.add(n);
    return got;
  };
  let best = new Set<number>(), core = 0;
  const done = new Set<number>();
  for (const c of edges.keys()) {
    if (done.has(c)) continue;
    const to = flood(c, (k) => edges.get(k)!), from = flood(c, (k) => back.get(k) ?? []);
    let n = 0;
    for (const k of to) if (from.has(k)) { n++; done.add(k); }
    if (n > core) { core = n; best = from; }
  }
  return best;
}

const strokeOf = (l: LevelDef, c: number): number => l.strokes.findIndex((s) => c >= s.chunk0 && c < s.chunk0 + s.pts.length / 3 - 1);

function nearest(l: LevelDef, x: number, y: number): number {
  let best = 1e9, at = -1;
  for (const s of l.strokes) if (s.mat === Mat.Bounce) for (let i = 0; i + 5 < s.pts.length; i += 3) {
    const d = Math.hypot((s.pts[i]! + s.pts[i + 3]!) / 2 - x, (s.pts[i + 1]! + s.pts[i + 4]!) / 2 - y);
    if (d < best) { best = d; at = s.chunk0 + i / 3; }
  }
  return at;
}

/** Chunks with a walkable top and air above it, as drawn. On a spinning stroke every chunk has its turn. */
function walkable(index: number): number[] {
  const l = LEVELS[index]!;
  const out: number[] = [];
  l.strokes.forEach((s) => {
    if (s.mat === Mat.Deadly) return;
    for (let i = 0; i + 5 < s.pts.length; i += 3) {
      const dx = s.pts[i + 3]! - s.pts[i]!, dy = s.pts[i + 4]! - s.pts[i + 1]!;
      if (s.motion?.type === 'spin') { out.push(s.chunk0 + i / 3); continue; }
      if (Math.abs(dy) > Math.abs(dx) * 0.95) continue;
      const x = s.pts[i]! + dx / 2, r = (s.pts[i + 2]! + s.pts[i + 5]!) / 2;
      const y = s.pts[i + 1]! + dy / 2 - r / Math.cos(Math.atan2(dy, dx)) - 2;
      if (clear(index, x, y, s.chunk0 + i / 3)) out.push(s.chunk0 + i / 3);
    }
  });
  return out;
}

/** No other ink in the way of a body with its feet at (x, y). */
function clear(index: number, x: number, y: number, self: number): boolean {
  for (const s of LEVELS[index]!.strokes) {
    if (s.motion) continue;
    for (let i = 0; i + 5 < s.pts.length; i += 3) {
      if (Math.abs(s.chunk0 + i / 3 - self) < 2) continue;
      for (let k = 0; k <= 4; k++) {
        const px = s.pts[i]! + ((s.pts[i + 3]! - s.pts[i]!) * k) / 4, py = s.pts[i + 1]! + ((s.pts[i + 4]! - s.pts[i + 1]!) * k) / 4;
        const r = s.pts[i + 2]! + 21;
        // One-way ink only matters where its top would hold the feet up instead.
        const lo = s.mat === Mat.OneWay ? y - 34 : y - 73;
        const d = py < lo ? lo - py : py > y - 19 ? py - y + 19 : 0;
        if (Math.hypot(px - x, d) < r) return false;
      }
    }
  }
  return true;
}

// node dev/reach.ts [shard/of | id...]
if (process.argv[1]?.endsWith('reach.ts')) {
  const args = process.argv.slice(2);
  const [a, b] = (args[0] ?? '0/1').split('/').map(Number);
  for (let i = 0; i < LEVELS.length; i++) {
    const l = LEVELS[i]!;
    if (args[0]?.includes('/') || !args.length ? i % b! !== a : !args.includes(l.id)) continue;
    const t0 = performance.now();
    const r = explore(i);
    const where = (cs: number[]): string => cs.map((c) => {
      const s = l.strokes.findIndex((q) => c >= q.chunk0 && c < q.chunk0 + q.pts.length / 3 - 1);
      const o = (c - l.strokes[s]!.chunk0) * 3;
      return `${s}@${Math.round(l.strokes[s]!.pts[o]!)},${Math.round(l.strokes[s]!.pts[o + 1]!)}`;
    }).join(' ');
    console.log(`${l.kanji} ${l.id}: ${r.ground.length - r.missed.length}/${r.ground.length}${r.missed.length ? ` MISSED ${where(r.missed)}` : ''}${r.safe.length ? ` SAFE ${where(r.safe)}` : ''}${r.pits.length ? ` PITS ${where(r.pits)}` : ''}  (${r.ticks} ticks, ${Math.round(performance.now() - t0)} ms)`);
  }
}
