/** Hand-made stages and small tools for testing the simulation. */
import { LEVELS } from '../src/shared/levels/index.ts';
import type { LevelDef, Motion, StrokeDef } from '../src/shared/levels/types.ts';
import { addPlayer, createWorld, step } from '../src/shared/sim/index.ts';
import { geoAt, gather, cMat, cSeg, sepBody } from '../src/shared/sim/geo.ts';
import { Mat, Phase, type Input, type PlayerState, type SimEvent, type World } from '../src/shared/types.ts';

export interface Line {
  /** x, y pairs. */
  at: number[];
  r?: number | number[];
  mat?: number;
  hp?: number;
  motion?: Motion;
}

/** Resample hand-drawn lines into strokes the way real stages are made. */
export function makeLevel(lines: Line[], extra: Partial<LevelDef> = {}): number {
  let chunk = 0;
  const strokes: StrokeDef[] = lines.map((l) => {
    const pts: number[] = [];
    const n = l.at.length / 2;
    const rad = (i: number) => (Array.isArray(l.r) ? l.r[i]! : (l.r ?? 18));
    for (let i = 0; i + 1 < n; i++) {
      const [x0, y0, x1, y1] = l.at.slice(i * 2, i * 2 + 4) as [number, number, number, number];
      const k = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 40));
      for (let j = i ? 1 : 0; j <= k; j++) pts.push(x0 + ((x1 - x0) * j) / k, y0 + ((y1 - y0) * j) / k, rad(i) + ((rad(i + 1) - rad(i)) * j) / k);
    }
    const s: StrokeDef = { pts, mat: l.mat ?? Mat.Solid, chunk0: chunk, hp: l.hp ?? 100, motion: l.motion };
    chunk += pts.length / 3 - 1;
    return s;
  });
  LEVELS.push({
    id: 'test' + LEVELS.length, kanji: '試', romaji: 'test', meaning: 'test',
    haiku: { jp: ['', '', ''], en: ['', '', ''] },
    strokes, chunkCount: chunk,
    spawns: [[300, 600], [700, 600], [1100, 600], [1500, 600], [500, 600], [900, 600]],
    drops: [[300, 1600]], hazards: [], gravity: 1, backdrop: 'void', pool: 'title', ...extra,
  });
  return LEVELS.length - 1;
}

export const FLOOR: Line = { at: [-200, 800, 2120, 800], hp: 255 };

/** A world in the middle of a fight on the given stage, n fighters, no talismans falling. */
export function arena(level: number, n = 2, seed = 1): World {
  const w = createWorld({ seed, level });
  for (let i = 0; i < n; i++) addPlayer(w, i);
  w.phase = Phase.Fight;
  w.phaseT = 1;
  w.dropIn = 1e9;
  for (const p of w.players) p.inv = 0;
  return w;
}

/** Feet at (x, footY), standing still. */
export function put(p: PlayerState, x: number, footY: number): PlayerState {
  p.x = x;
  p.y = footY - 46;
  p.vx = p.vy = 0;
  p.inv = 0;
  return p;
}

export const no: Input = { buttons: 0, aim: 0 };
export function run(w: World, ticks: number, inputs: (Input | undefined)[] | ((t: number) => (Input | undefined)[]) = [], each?: (t: number, ev: SimEvent[]) => void): SimEvent[] {
  const all: SimEvent[] = [];
  for (let t = 0; t < ticks; t++) {
    const ev: SimEvent[] = [];
    step(w, typeof inputs === 'function' ? inputs(t) : inputs, ev);
    all.push(...ev);
    each?.(t, ev);
  }
  return all;
}

/** How deep a body is inside solid ink right now. */
export function depth(w: World, p: PlayerState, movingToo = true): number {
  // geoAt poses the stage at the end of the coming step; dt 0 asks for right now.
  const ts = w.ts;
  w.ts = 0;
  const g = geoAt(w);
  w.ts = ts;
  const n = gather(w, g, p.x - 25, p.y - 50, p.x + 25, p.y + 50);
  let d = 0;
  for (let i = 0; i < n; i++) {
    if (cMat[i] === Mat.OneWay || cSeg[i]! < 0) continue;
    if (!movingToo && g.moves[g.stroke[cSeg[i]!]!]) continue;
    d = Math.max(d, -sepBody(i, p.x, p.y));
  }
  return d;
}

export function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Somebody hammering the keyboard: holds things for a while, sweeps the aim. */
export function masher(seed: number, mask = 127): () => Input {
  const r = rng(seed);
  const i: Input = { buttons: 0, aim: 0 };
  return () => {
    for (let b = 1; b <= 64; b <<= 1) if (mask & b && r() < 0.07) i.buttons ^= b;
    if (r() < 0.12) i.aim = (r() - 0.5) * 2 * Math.PI;
    return { ...i };
  };
}
