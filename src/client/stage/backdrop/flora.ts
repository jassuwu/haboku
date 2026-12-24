/** Things that grow, and birds: small brush drawings the motifs are composed of. */
import { TAU, lerp, noise1 } from '../ink.ts';
import type { Scene } from './scene.ts';

/** A leaf or blade: enters thin, swells, leaves on a long point. */
export function leaf(s: Scene, x: number, y: number, ang: number, len: number, w: number, ink: number, bend = 0): void {
  const pts: number[] = [];
  for (let i = 0; i <= 5; i++) {
    const f = i / 5;
    const a = ang + bend * f;
    pts.push(x + Math.cos(a) * len * f, y + Math.sin(a) * len * f, Math.max(0.5, w * Math.sin(Math.PI * Math.min(1, f ** 0.62 * 0.97 + 0.03))), lerp(0.95, 0.5, f));
  }
  s.line(pts, { ink, fray: 0.2 });
}

export function bambooStalk(s: Scene, x: number, y0: number, y1: number, hw: number, lean: number, ink: number): (y: number) => number {
  const h = y0 - y1;
  const bow = s.in(-24, 24);
  const px = (y: number): number => {
    const f = (y0 - y) / h;
    return x + lean * f + Math.sin(Math.PI * f) * bow;
  };
  let y = y0;
  let seg = s.in(70, 110);
  while (y > y1) {
    const top = Math.max(y1, y - seg);
    const pts: number[] = [];
    for (let i = 0; i <= 6; i++) {
      const f = i / 6;
      const yy = lerp(y - 3, top + 4, f);
      // Each joint flares: the brush is pressed at both ends and lightened in the middle.
      pts.push(px(yy), yy, hw * (0.86 + 0.2 * Math.abs(f - 0.5) ** 1.3 * 2), 0.42 + 0.5 * Math.abs(f - 0.45));
    }
    s.line(pts, { ink, fray: 0.15 });
    s.line([px(top) - hw * 1.12, top + 1.5, 1.4, 0.9, px(top), top - 1.5, 2.3, 1, px(top) + hw * 1.12, top + 1, 1.2, 0.9], { ink: Math.min(0.5, ink * 1.9), fray: 0.1 });
    y = top;
    seg = Math.min(190, seg * 1.12);
  }
  return px;
}

/** The 个 and 介 clusters every bamboo painter drills. */
export function bambooLeaves(s: Scene, x: number, y: number, dir: number, scale: number, ink: number): void {
  const tx = x + dir * scale * s.in(34, 64);
  const ty = y + scale * s.in(-16, 20);
  s.line([x, y, 1.6 * scale, 0.8, (x + tx) / 2, (y + ty) / 2 - 7 * scale, 1.2 * scale, 0.7, tx, ty, 0.9 * scale, 0.6], { ink });
  const n = 3 + Math.floor(s.rnd() * 3);
  for (let i = 0; i < n; i++) {
    const spread = lerp(-0.75, 0.75, n === 1 ? 0.5 : i / (n - 1));
    const a = Math.PI / 2 - dir * 0.5 - spread * 0.95 + s.in(-0.12, 0.12);
    leaf(s, tx + s.in(-3, 3), ty, a, scale * s.in(62, 118), scale * s.in(5, 8.5), ink * s.in(0.8, 1.35), s.in(-0.18, 0.18));
  }
}

/** A gnarled limb through the given points; returns the smoothed path for hanging things on. */
export function limb(s: Scene, way: number[], w0: number, w1: number, ink: number, load = 0.72): number[] {
  const pts: number[] = [];
  const n = way.length / 2;
  const k = 6;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < (i === n - 2 ? k + 1 : k); j++) {
      const f = (i + j / k) / (n - 1);
      const t = j / k;
      const e = t * t * (3 - 2 * t) * 0.4 + t * 0.6;
      const x = lerp(way[i * 2]!, way[i * 2 + 2]!, e) + noise1(f * n * 2.2, s.seed + i) * w0 * 0.3;
      const y = lerp(way[i * 2 + 1]!, way[i * 2 + 3]!, e) + noise1(f * n * 2.2, s.seed + i + 40) * w0 * 0.3;
      const w = lerp(w0, w1, f ** 0.8) * (1 + noise1(f * n * 3, s.seed + 80) * 0.24);
      pts.push(x, y, Math.max(0.7, w), Math.max(0.15, load + noise1(f * n * 1.7, s.seed + 120) * 0.3 - f * 0.12));
    }
  }
  s.line(pts, { ink, fray: 0.6 });
  return pts;
}

/** Fan of needles over a soft pad: one cloud of a pine. */
export function needles(s: Scene, x: number, y: number, w: number, ink: number): void {
  const fans = Math.max(2, Math.round(w / 26));
  for (let f = 0; f < fans; f++) {
    const fx = x + ((f + 0.5) / fans - 0.5) * w * 1.7 + s.in(-5, 5);
    const fy = y - (1 - ((f + 0.5) / fans - 0.5) ** 2 * 4) * w * 0.2 + s.in(-3, 3);
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * lerp(0.04, 0.96, i / (n - 1)) + s.in(-0.07, 0.07);
      const len = s.in(19, 29);
      s.line([fx, fy, 0.8, 0.9, fx + Math.cos(a) * len * 0.6, fy + Math.sin(a) * len * 0.6, 1.15, 0.8, fx + Math.cos(a) * len, fy + Math.sin(a) * len, 0.5, 0.5], { ink: ink * s.in(0.75, 1.3), fray: 0.1, wet: 0.1 });
    }
  }
}

/** A single five-petalled blossom, seen from a random angle. */
export function blossom(s: Scene, x: number, y: number, size: number, ink: number): void {
  const a0 = s.rnd() * TAU;
  const tilt = s.in(0.55, 1);
  const roll = s.rnd() * TAU;
  const put = (a: number, d: number): [number, number] => {
    const px = Math.cos(a) * d;
    const py = Math.sin(a) * d * tilt;
    return [x + px * Math.cos(roll) - py * Math.sin(roll), y + px * Math.sin(roll) + py * Math.cos(roll)];
  };
  for (let i = 0; i < 5; i++) {
    const a = a0 + (i * TAU) / 5 + s.in(-0.1, 0.1);
    const [x0, y0] = put(a, size * 0.32);
    const [x1, y1] = put(a, size * 0.92);
    s.line([x0, y0, size * 0.2, 0.7, (x0 + x1) / 2, (y0 + y1) / 2, size * 0.36, 0.85, x1, y1, size * 0.24, 0.95], { ink: ink * s.in(0.6, 1.2), fray: 0.05, wet: 0.5 });
  }
  for (let i = 0; i < 6; i++) {
    const a = s.rnd() * TAU;
    const [x1, y1] = put(a, size * s.in(0.3, 0.55));
    s.line([x + (x1 - x) * 0.35, y + (y1 - y) * 0.35, 0.4, 1, x1, y1, 0.9, 1], { ink: ink * 2.6, fray: 0, wet: 0 });
  }
}

/** Small flock leaving the picture: two flicks each. */
export function birds(s: Scene, x: number, y: number, n: number, dir: number, ink: number): void {
  let bx = x;
  let by = y;
  for (let i = 0; i < n; i++) {
    const k = s.in(7, 13) * (1 - i * 0.05);
    const flap = s.in(0.25, 0.75);
    s.line([bx - k, by - k * flap, 0.6, 0.7, bx - k * 0.4, by - k * flap * 0.75, 1.7, 0.9, bx, by, 1.1, 1], { ink, fray: 0.1 });
    s.line([bx, by, 1.1, 1, bx + k * 0.5, by - k * flap * 0.9, 1.7, 0.9, bx + k * 1.15, by - k * flap * 0.7, 0.5, 0.6], { ink, fray: 0.1 });
    bx += dir * s.in(24, 46);
    by += s.in(-20, 12);
  }
}

/** Grass or reeds from one root. */
export function tuft(s: Scene, x: number, y: number, n: number, len: number, lean: number, ink: number): void {
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + lean * 0.5 + s.in(-0.42, 0.42);
    leaf(s, x + s.in(-1, 1) * n * 2.2, y + s.in(-4, 4), a, len * s.in(0.55, 1.1), s.in(1.5, 3), ink * s.in(0.7, 1.3), lean * s.in(0.4, 1.2) + s.in(-0.2, 0.2));
  }
}

/** 薄 pampas grass: a long arc and a soft plume. */
export function susuki(s: Scene, x: number, y: number, len: number, dir: number, ink: number): void {
  const pts: number[] = [];
  let px = x;
  let py = y;
  let a = -Math.PI / 2 + dir * s.in(0.02, 0.16);
  const n = 9;
  for (let i = 0; i <= n; i++) {
    pts.push(px, py, lerp(2.1, 0.8, i / n), 0.8);
    a += dir * (0.02 + (i / n) ** 2.2 * 0.17);
    px += (Math.cos(a) * len) / n;
    py += (Math.sin(a) * len) / n;
  }
  s.line(pts, { ink, fray: 0.2 });
  const m = 15;
  for (let i = 0; i < m; i++) {
    const f = lerp(0.7, 1, i / m);
    const k = Math.min(n - 1, Math.floor(f * n)) * 4;
    const u = f * n - Math.floor(f * n);
    const qx = lerp(pts[k]!, pts[k + 4]!, u);
    const qy = lerp(pts[k + 1]!, pts[k + 5]!, u);
    const b = a + dir * s.in(-0.1, 0.85) - (i % 2 ? 0.55 * dir : 0);
    leaf(s, qx, qy, b, s.in(24, 48) * (1.25 - (f - 0.7) * 1.6), s.in(1.2, 2.1), ink * 0.72, dir * 0.6);
  }
}

export interface Shoot {
  x: number;
  y: number;
  ang: number;
  w: number;
  /** 0 at the root, 1 at the tip. */
  f: number;
}

/** Grow a crooked limb joint by joint; `at` is called at every joint so others can grow from it. */
export function grow(
  s: Scene, x: number, y: number, ang: number,
  o: { joints: number; seg: number; w: number; tip?: number; zig: number; drift?: number; ink: number; load?: number },
  at?: (j: Shoot) => void,
): number[] {
  const way = [x, y];
  const joints: Shoot[] = [];
  let a = ang;
  let flip = s.rnd() < 0.5 ? 1 : -1;
  for (let i = 1; i <= o.joints; i++) {
    const f = i / o.joints;
    const turn = a + flip * o.zig * s.in(0.5, 1.25);
    const len = o.seg * s.in(0.65, 1.25) * (1 - f * 0.3);
    x += Math.cos(turn) * len;
    y += Math.sin(turn) * len;
    way.push(x, y);
    joints.push({ x, y, ang: turn, w: lerp(o.w, o.tip ?? 1, f ** 0.8), f });
    a += (o.drift ?? 0) / o.joints;
    flip = s.rnd() < 0.8 ? -flip : flip;
  }
  const path = limb(s, way, o.w, o.tip ?? 1, o.ink, o.load);
  if (at) for (const j of joints) at(j);
  return path;
}

/** A heron standing in the shallows, waiting. */
export function heron(s: Scene, x: number, y: number, k: number, dir: number, ink: number): void {
  const X = (v: number): number => x + v * k * dir;
  const Y = (v: number): number => y - v * k;
  s.line([X(-34), Y(58), 1 * k, 0.6, X(-14), Y(72), 8 * k, 0.7, X(6), Y(80), 9 * k, 0.75, X(20), Y(86), 3 * k, 0.8], { ink: ink * 0.7, fray: 0.5 });
  s.line([X(-40), Y(52), 0.8 * k, 0.9, X(-18), Y(66), 4 * k, 0.95, X(-2), Y(72), 2 * k, 0.8], { ink: ink * 1.1, fray: 0.6 });
  s.line([X(16), Y(84), 4 * k, 0.8, X(27), Y(98), 2.6 * k, 0.8, X(18), Y(112), 2.1 * k, 0.8, X(22), Y(127), 2.2 * k, 0.8, X(31), Y(130), 3.2 * k, 0.9], { ink: ink * 0.75, fray: 0.1 });
  s.line([X(31), Y(130), 2 * k, 1, X(42), Y(127), 1.2 * k, 1, X(55), Y(122), 0.5 * k, 0.9], { ink: ink * 1.3, fray: 0 });
  s.line([X(29), Y(132), 1.6 * k, 1, X(18), Y(131), 1.1 * k, 0.9, X(4), Y(124), 0.5 * k, 0.8], { ink: ink * 1.4, fray: 0 });
  s.line([X(2), Y(74), 1.2 * k, 0.9, X(4), Y(38), 0.8 * k, 0.9, X(2), Y(-4), 0.7 * k, 0.8], { ink: ink * 1.2, fray: 0 });
  s.line([X(8), Y(74), 1.1 * k, 0.9, X(15), Y(48), 0.8 * k, 0.9, X(3), Y(36), 0.7 * k, 0.8], { ink: ink * 1.1, fray: 0 });
  for (let i = 0; i < 3; i++) s.line([X(-26 + i * 7), Y(-5 - i * 5), 0.6, 0.5, X(2), Y(-7 - i * 6), 1.5, 0.4, X(32 - i * 8), Y(-5 - i * 5), 0.5, 0.3], { ink: ink * 0.7, fray: 0.8 });
}

/** A shrine gate. */
export function torii(s: Scene, x: number, y: number, k: number, ink: number): void {
  const p = (pts: number[], i = 1): void => s.line(pts.map((v, j) => (j % 4 === 0 ? x + v * k : j % 4 === 1 ? y - v * k : j % 4 === 2 ? v * k : v)), { ink: ink * i, fray: 0.25 });
  p([-37, 0, 4, 0.8, -34, 60, 3.6, 0.7, -32, 104, 3.4, 0.8]);
  p([37, 0, 4, 0.8, 34, 60, 3.6, 0.6, 32, 104, 3.4, 0.7]);
  p([-66, 120, 3, 0.95, -36, 110, 5, 0.95, 0, 107, 4.6, 0.85, 36, 110, 5, 0.75, 66, 120, 2.4, 0.7], 1.15);
  p([-46, 82, 2.6, 0.9, 0, 81, 3, 0.7, 46, 82, 2.4, 0.6]);
  p([0, 84, 4, 0.8, 0, 102, 4, 0.7], 0.9);
}
