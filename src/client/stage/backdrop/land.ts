/** Mountains, rivers, roofs, snow: the landscapes. */
import { PAPER } from '../../../shared/constants.ts';
import { SUMI } from '../../../shared/identity.ts';
import { clamp01, fbm1, lerp, noise1, smooth } from '../ink.ts';
import { FH, FW, U, cloud } from './field.ts';
import { birds, grow, heron, leaf, needles, torii, tuft } from './flora.ts';
import { GROUND } from './scene.ts';
import type { Motif, Scene } from './scene.ts';

interface Peak {
  x: number;
  h: number;
  w: number;
  p: number;
}

/** Crest line made of separate peaks: sharp where they are steep, joined by saddles, with lesser summits
 *  leaning on the great ones. */
export function range(peaks: Peak[], base: number, seed: number, jag = 1): (x: number) => number {
  return (x) => {
    let top = 0;
    const warp = noise1(x / 170, seed + 21);
    for (const k of peaks) {
      const d = Math.abs(x + warp * k.w * 0.16 - k.x) / k.w;
      if (d < 1) top = Math.max(top, k.h * (1 - d) ** k.p);
    }
    const ridge = 1 - Math.abs(noise1(x / 88, seed + 31));
    const n = fbm1(x / 60, seed) * 0.5 + noise1(x / 13, seed + 3) * 0.2 + ridge * ridge * 0.9;
    return base - top - n * (9 + top * 0.13) * jag;
  };
}

/** Little standing trees along a crest, thickest in the saddles. */
function treeline(s: Scene, crest: (x: number) => number, x0: number, x1: number, n: number, size: number, ink: number): void {
  for (let i = 0; i < n; i++) {
    const x = s.in(x0, x1);
    const y = crest(x) + 4;
    const h = size * s.in(0.6, 1.3);
    s.line([x, y, 0.9, 0.9, x + s.in(-1.5, 1.5), y - h, 0.7, 0.8], { ink, fray: 0 });
    for (let k = 0; k < 4; k++) {
      const f = 0.35 + k * 0.2;
      const w = h * 0.42 * (1.15 - f * 0.75);
      s.line([x - w, y - h * f + w * 0.28, 0.7, 0.6, x, y - h * f - 1, h * 0.075, 0.9, x + w, y - h * f + w * 0.3, 0.7, 0.6], { ink: ink * 1.1, fray: 0.4 });
    }
  }
}

/** Axe-cut strokes: short, dry, pulled from the crest down the fall of the rock. */
function cuts(s: Scene, crest: (x: number) => number, x0: number, x1: number, n: number, ink: number): void {
  for (let i = 0; i < n; i++) {
    const x = s.in(x0, x1);
    const fall = (crest(x + 10) - crest(x - 10)) / 20;
    const run = Math.sign(fall || 1) * Math.min(1, 1 / (Math.abs(fall) + 0.35));
    const len = s.in(30, 105);
    const deep = s.in(0, 46);
    const pts: number[] = [];
    for (let k = 0; k <= 4; k++) {
      const f = k / 4;
      pts.push(x + run * len * 0.5 * f * (1.25 - f * 0.45), crest(x) + 3 + deep + len * f, lerp(4.4, 0.8, f) * s.in(0.8, 1.1), lerp(0.5, 0.1, f));
    }
    s.line(pts, { ink, fray: 0.9 });
  }
}

export const mountains: Motif = (s) => {
  const { f, r } = s;
  const d = -s.side; // towards the empty side
  const far = range([
    { x: s.at(s.in(0.3, 0.4)), h: s.in(300, 370), w: 620, p: 1.7 },
    { x: s.at(s.in(0.12, 0.2)), h: s.in(200, 260), w: 480, p: 1.5 },
    { x: s.at(s.in(0.55, 0.62)), h: s.in(110, 170), w: 460, p: 1.6 },
  ], 520, s.seed + 1, 0.8);
  const tall: Peak[] = [];
  for (let i = 0; i < 6; i++) tall.push({ x: s.at(0.01 + i * 0.056 + s.in(-0.012, 0.012)), h: s.in(330, 520) * (1 - i * 0.13) * (i % 2 ? 0.72 : 1), w: s.in(85, 150), p: s.in(0.5, 0.85) });
  const mid = range(tall, 740, s.seed + 2, 0.8);
  const low = range([
    { x: s.at(0.02), h: s.in(170, 230), w: 420, p: 1.2 },
    { x: s.at(s.in(0.17, 0.22)), h: s.in(90, 130), w: 330, p: 1.3 },
    { x: s.at(s.in(0.93, 1)), h: s.in(70, 120), w: 360, p: 1.4 },
  ], 960, s.seed + 3, 1);
  return [
    () => {
      f.ridge(far, { ink: 0.1, fade: 300, x0: Math.min(s.at(-0.2), s.at(0.94)), x1: Math.max(s.at(-0.2), s.at(0.94)), rough: 0.45, edge: 9 }, s.seed % 97);
      f.mist(s.at(0.34), 520, 620, 90, 0.9, s.seed % 31);
      f.commit(r, SUMI);
    },
    () => {
      f.ridge(mid, { ink: 0.22, fade: 430, x0: Math.min(s.at(-0.3), s.at(0.42)), x1: Math.max(s.at(-0.3), s.at(0.42)), rough: 1, edge: 4 }, s.seed % 89);
      f.mist(s.at(0.1), 640, 460, 110, 1, s.seed % 29);
      f.mist(s.at(0.22), 480, 330, 60, 0.9, s.seed % 23);
      f.commit(r, SUMI);
      const a = Math.min(s.at(0.0), s.at(0.3));
      cuts(s, mid, a, a + 600, 34, 0.17);
      treeline(s, mid, a + 30, a + 590, 15, 19, 0.26);
    },
    () => {
      f.ridge(low, { ink: 0.2, fade: 260, x0: PAD0, x1: PAD1, rough: 0.6, edge: 5 }, s.seed % 83);
      f.mist(960, 1010, 900, 150, 0.9, s.seed % 19);
      f.commit(r, SUMI);
      const a = Math.min(s.at(0.01), s.at(0.2));
      treeline(s, low, a, a + 400, 13, 42, 0.26);
      birds(s, s.at(0.66), s.in(60, 130), 6, d, 0.36);
    },
  ];
};
const PAD0 = -700;
const PAD1 = 2620;

/** Long level strokes of still water around y, denser towards the bottom. */
export function water(s: Scene, x0: number, x1: number, y0: number, y1: number, n: number, ink: number): void {
  for (let i = 0; i < n; i++) {
    const v = s.rnd() ** 0.7;
    const y = lerp(y0, y1, v);
    const len = lerp(90, 460, v) * s.in(0.5, 1.2);
    const x = s.in(x0, x1 - len * 0.5);
    const pts: number[] = [];
    for (let k = 0; k <= 7; k++) {
      const q = k / 7;
      pts.push(x + len * q, y + noise1(q * 3 + i * 9, s.seed) * 3.2, lerp(1, 3.4, v) * Math.sin(Math.PI * (0.08 + q * 0.86)) + 0.4, 0.42 - q * 0.22);
    }
    s.line(pts, { ink: ink * s.in(0.6, 1.2), fray: 0.9 });
  }
}

/** Fisherman poling a flat boat. */
function boat(s: Scene, x: number, y: number, k: number, dir: number, ink: number): void {
  const X = (v: number): number => x + v * k * dir;
  s.line([X(-62), y - 9 * k, 1.5, 0.9, X(-34), y + 3 * k, 5 * k, 1, X(8), y + 6 * k, 6 * k, 0.95, X(44), y + 1 * k, 4 * k, 0.9, X(70), y - 12 * k, 1.2, 0.7], { ink, fray: 0.2 });
  s.line([X(20), y - 2 * k, 4 * k, 1, X(18), y - 16 * k, 6.4 * k, 1, X(15), y - 28 * k, 3.4 * k, 1], { ink, fray: 0.1 });
  // Straw hat, then the pole.
  s.line([X(1), y - 28 * k, 1, 0.9, X(14), y - 37 * k, 3.6 * k, 1, X(29), y - 28 * k, 1, 0.9], { ink, fray: 0.1 });
  s.line([X(-18), y - 74 * k, 0.9, 0.9, X(16), y - 18 * k, 1.3, 0.9, X(38), y + 26 * k, 0.9, 0.5], { ink: ink * 0.9, fray: 0.2 });
  for (let i = 0; i < 4; i++) s.line([X(-60 + i * 14), y + (15 + i * 6) * k, 0.6, 0.5, X(10 + i * 4), y + (17 + i * 6) * k, 1.7, 0.4, X(64 - i * 9), y + (15 + i * 6) * k, 0.5, 0.3], { ink: ink * 0.6, fray: 0.8 });
}

export const river: Motif = (s) => {
  const { f, r } = s;
  const hills = range([
    { x: s.at(s.in(0.16, 0.24)), h: s.in(170, 230), w: 560, p: 1.9 },
    { x: s.at(s.in(0.42, 0.52)), h: s.in(80, 130), w: 520, p: 1.8 },
    { x: s.at(s.in(0.72, 0.8)), h: s.in(50, 80), w: 420, p: 1.8 },
  ], 380, s.seed + 1, 0.6);
  const bank = range([
    { x: s.at(-0.02), h: 210, w: 560, p: 1.3 },
    { x: s.at(0.14), h: 90, w: 330, p: 1.3 },
  ], 930, s.seed + 2, 0.9);
  return [
    () => {
      f.ridge(hills, { ink: 0.12, fade: 150, x0: PAD0 + 200, x1: PAD1 - 200, rough: 0.3, edge: 9 }, s.seed % 97);
      f.mist(960, 420, 1100, 46, 0.8, s.seed % 31);
      // Sandbars: lens-shaped washes lying on the water.
      for (let i = 0; i < 6; i++) {
        const cx = s.at(s.in(0.05, 0.95));
        const cy = 470 + i * 78 + s.in(-16, 16);
        const rx = s.in(190, 420);
        const ry = 7 + i * 3.2;
        const q = s.in(0, 200);
        f.paint(cx - rx, cy - ry * 2, cx + rx, cy + ry * 3, (x, y) => {
          const u = (x - cx) / rx;
          const v = (y - cy) / ry - (cloud(q + x / 16, q) - 0.5) * 1.6;
          const e = 1 - u * u;
          return e <= 0 ? 0 : 0.11 * e * smooth(-1, -0.7, v) * smooth(3 * e, 0, v) * (0.6 + cloud(x / 7, y / 2.4) * 0.8);
        });
      }
      f.commit(r, SUMI);
    },
    () => {
      f.ridge(bank, { ink: 0.22, fade: 230, x0: Math.min(s.at(-0.25), s.at(0.33)), x1: Math.max(s.at(-0.25), s.at(0.33)), rough: 0.6, edge: 5 }, s.seed % 89);
      f.commit(r, SUMI);
      water(s, -200, 2120, 470, GROUND + 60, 46, 0.2);
    },
    () => {
      for (let i = 0; i < 7; i++) {
        const u = s.in(0.01, 0.25);
        tuft(s, s.at(u), bank(s.at(u)) + 16, 9, s.in(70, 130), -s.side * 0.35, 0.24);
      }
      if (s.rnd() < 0.5) boat(s, s.at(s.in(0.83, 0.88)), s.in(820, 880), 1.25, s.side, 0.42);
      else heron(s, s.at(s.in(0.84, 0.9)), s.in(860, 930), 1.2, s.side, 0.34);
      birds(s, s.at(0.8), s.in(150, 230), 4, -s.side, 0.3);
    },
  ];
};

/** A thatched or tiled house seen three-quarters on. x,y is the middle of its base. */
function house(s: Scene, x: number, y: number, k: number, dir: number, ink: number): void {
  const X = (v: number): number => x + v * k * dir;
  const Y = (v: number): number => y - v * k;
  // Roof plane: hatching first, so its outline closes over it.
  for (let i = 0; i <= 12; i++) {
    const q = i / 12;
    const tx = lerp(-34, 30, q);
    const bx = lerp(-62, 46, q);
    s.line([X(tx), Y(76), 2.6 * k, 0.6, X((tx + bx) / 2 + 2), Y(54), 4 * k, 0.45, X(bx), Y(35), 3 * k, 0.3], { ink: ink * 0.55, fray: 0.8 });
  }
  s.line([X(-40), Y(80), 1.6 * k, 0.9, X(-4), Y(78), 3 * k, 1, X(37), Y(80), 1.8 * k, 0.9], { ink, fray: 0.2 });
  s.line([X(-37), Y(79), 1.4 * k, 0.9, X(-52), Y(52), 1.9 * k, 0.8, X(-72), Y(33), 1.1 * k, 0.8], { ink, fray: 0.2 });
  s.line([X(-72), Y(33), 1.2 * k, 0.9, X(-10), Y(31), 2.4 * k, 0.8, X(52), Y(33), 1.6 * k, 0.8], { ink, fray: 0.3 });
  // Gable end.
  s.line([X(34), Y(80), 1.6 * k, 0.9, X(50), Y(54), 2 * k, 0.9, X(72), Y(38), 1.2 * k, 0.8], { ink, fray: 0.2 });
  s.line([X(35), Y(78), 1 * k, 0.8, X(42), Y(52), 1.2 * k, 0.8, X(52), Y(33), 1 * k, 0.8], { ink: ink * 0.8, fray: 0.2 });
  // Walls and an open front.
  for (const v of [-54, -22, 12, 43, 61]) s.line([X(v), Y(v > 50 ? 40 : 31), 1.1 * k, 0.8, X(v), Y(0), 0.9 * k, 0.7], { ink: ink * 0.85, fray: 0.1 });
  s.line([X(-20), Y(15), 11 * k, 0.75, X(10), Y(15), 11 * k, 0.6], { ink: ink * 0.5, fray: 0.4 });
  s.line([X(-60), Y(1), 0.9 * k, 0.6, X(0), Y(-1), 1.3 * k, 0.5, X(66), Y(1), 0.6 * k, 0.4], { ink: ink * 0.7, fray: 0.7 });
}

export const village: Motif = (s) => {
  const { f, r } = s;
  const back = range([
    { x: s.at(s.in(0.2, 0.3)), h: s.in(260, 330), w: 720, p: 1.7 },
    { x: s.at(s.in(0.6, 0.7)), h: s.in(120, 170), w: 560, p: 1.7 },
  ], 520, s.seed + 1, 0.7);
  const slope = (x: number): number => {
    const u = (x - s.at(0)) * -s.side;
    return 700 + smooth(-40, 900, u) * 330 + fbm1(x / 90, s.seed) * 16;
  };
  return [
    () => {
      f.ridge(back, { ink: 0.1, fade: 300, x0: PAD0 + 100, x1: PAD1 - 100, rough: 0.35, edge: 9 }, s.seed % 97);
      f.mist(s.at(0.3), 540, 760, 80, 0.95, s.seed % 31);
      f.commit(r, SUMI);
    },
    () => {
      f.ridge(slope, { ink: 0.17, fade: 210, x0: Math.min(s.at(-0.3), s.at(0.5)), x1: Math.max(s.at(-0.3), s.at(0.5)), rough: 0.4, edge: 6 }, s.seed % 89);
      f.mist(s.at(0.12), 860, 420, 60, 0.7, s.seed % 17);
      f.commit(r, SUMI);
      const a = Math.min(s.at(0.0), s.at(0.13));
      treeline(s, (x) => slope(x) - 4, a, a + 300, 13, 74, 0.17);
    },
    () => {
      const list = [[0.055, 1.02, 12], [0.125, 1.22, 40], [0.205, 0.98, 22], [0.285, 0.84, 30]] as const;
      const gap = s.in(0.88, 1.12);
      const first = s.in(-0.01, 0.02);
      for (const [u, k, dy] of list.slice(0, s.rnd() < 0.6 ? 4 : 3)) {
        const x = s.at(first + u * gap + s.in(-0.008, 0.008));
        house(s, x, slope(x) + dy, k * s.in(0.92, 1.08), s.rnd() < 0.5 ? 1 : -1, 0.34);
      }
      if (s.rnd() < 0.5) {
        const tx = s.at(s.in(0.34, 0.39));
        const ty = slope(tx) + 22;
        torii(s, tx, ty, s.in(0.8, 0.95), 0.27);
        for (let i = 0; i < 3; i++) s.line([tx - 70 + i * 9, ty + i * 7, 0.7, 0.5, tx, ty - 1 + i * 8, 2.4, 0.4, tx + 74 - i * 14, ty + 1 + i * 7, 0.6, 0.3], { ink: 0.16, fray: 0.9 });
      }
      // Smoke from one of them, bent by a breeze.
      const x = s.at(first + 0.125 * gap);
      const y = slope(x) - 60;
      for (let i = 0; i < 3; i++) {
        const pts: number[] = [];
        for (let k = 0; k <= 9; k++) {
          const q = k / 9;
          pts.push(x + i * 6 - s.side * q * q * 170 + Math.sin(q * 7 + i) * 15 * q, y - q * (250 + i * 26), 2 + q * 11, 0.5 - q * 0.4);
        }
        s.line(pts, { ink: 0.13, fray: 1 });
      }
      for (let i = 0; i < 6; i++) {
        const q = s.at(s.in(0.02, 0.34));
        tuft(s, q, slope(q) + 56, 7, 44, -s.side * 0.2, 0.2);
      }
      birds(s, s.at(0.74), s.in(130, 210), 5, -s.side, 0.32);
    },
  ];
};

export const snow: Motif = (s) => {
  const { f, r } = s;
  const back = range([
    { x: s.at(s.in(0.14, 0.22)), h: s.in(300, 370), w: 640, p: 1.35 },
    { x: s.at(s.in(0.46, 0.56)), h: s.in(130, 200), w: 480, p: 1.4 },
    { x: s.at(s.in(0.84, 0.92)), h: s.in(180, 240), w: 420, p: 1.4 },
  ], 620, s.seed + 1, 1);
  const near = (x: number): number => {
    const u = (x - s.at(0)) * -s.side;
    return 850 + smooth(-100, 1100, u) * 150 + fbm1(x / 260, s.seed + 5) * 42;
  };
  const flakes: number[] = [];
  for (let i = 0; i < 210; i++) flakes.push(s.in(-230, 2150), s.in(-130, 900), s.in(1.8, 5.2) * (s.rnd() < 0.12 ? 1.7 : 1));
  return [
    () => {
      // Snow is the paper: paint the sky behind it and leave everything white alone.
      const q = s.seed % 200;
      f.along(back, -900, (x, y, t) => {
        const n = cloud(q + x / 13, q + y / 8);
        return (0.05 + 0.17 * n * Math.exp(-t / 210) + 0.05 * n) * smooth(0, 5, t);
      });
      // Rock showing where the snow slid off, more of it on the lee side.
      const lee = s.rnd() < 0.5 ? 1 : -1;
      f.along(back, 300, (x, y, t, slope) => {
        const face = smooth(-0.25, 0.7, slope * lee);
        const bare = cloud(q + 40 + (x - t * lee * 0.7) / 5, q + (t + x * lee * 0.12) / 13);
        return 0.23 * smooth(0.66 - face * 0.2, 0.84 - face * 0.16, bare) * Math.exp(-t / 105) * smooth(300, 180, t) * smooth(0, 6, t) * (0.55 + cloud(x / 3, y / 3) * 0.8);
      });
      f.then(() => punch(f.d, flakes));
      f.commit(r, SUMI);
      cuts(s, back, -60, 1980, 46, 0.15);
    },
    () => {
      // A breath of shadow above the drift makes its edge; below it the paper is untouched.
      f.along(near, -100, (x, y, t) => 0.12 * smooth(100, 0, t) * (0.6 + cloud(x / 9, y / 9) * 0.8));
      f.commit(r, SUMI);
    },
    () => {
      // One bare tree.
      const x = s.at(s.in(0.07, 0.12));
      const d = -s.side;
      const twigs = (p: number[], from: number): void => {
        for (let k = from; k < p.length - 4; k += 12) leaf(s, p[k]!, p[k + 1]!, -Math.PI / 2 + s.in(-1.1, 1.1), s.in(26, 74), 1.7, 0.24, s.in(-0.5, 0.5));
      };
      twigs(grow(s, x, near(x) + 24, -Math.PI / 2 - s.in(-0.12, 0.1), { joints: 5, seg: 150, w: s.in(15, 21), tip: 2.4, zig: 0.17, ink: 0.3 }, (j) => {
        if (j.f > 0.95) return;
        const out = s.rnd() < 0.68 ? d : -d;
        twigs(grow(s, j.x, j.y, -Math.PI / 2 + out * s.in(0.7, 1.15), { joints: 3, seg: 105 * (1.15 - j.f * 0.5), w: j.w * 0.55, tip: 1, zig: 0.34, drift: -out * 0.5, ink: 0.28 }, (q) => {
          if (s.rnd() < 0.6) grow(s, q.x, q.y, q.ang + s.in(-0.9, 0.9), { joints: 2, seg: 62, w: Math.max(1.6, q.w * 0.6), tip: 0.7, zig: 0.3, ink: 0.26 });
        }), 8);
      }), 32);
      for (let i = 0; i < 7; i++) {
        const gx = s.at(s.in(0.03, 0.97));
        tuft(s, gx, near(gx) + 12, 5, 44, s.in(-0.5, 0.5), 0.26);
      }
    },
  ];
};

/** Leave round holes in a wash: falling snow. `list` is x, y, r in world units. */
function punch(d: Float32Array, list: number[]): void {
  for (let i = 0; i < list.length; i += 3) {
    const cx = (list[i]! - PAPER.x) / U;
    const cy = (list[i + 1]! - PAPER.y) / U;
    const rr = list[i + 2]! / U;
    for (let y = Math.max(0, Math.floor(cy - rr - 1)); y <= Math.min(FH - 1, cy + rr + 1); y++) {
      for (let x = Math.max(0, Math.floor(cx - rr - 1)); x <= Math.min(FW - 1, cx + rr + 1); x++) {
        d[y * FW + x]! *= smooth(rr - 0.7, rr + 0.7, Math.hypot(x - cx, y - cy));
      }
    }
  }
}

export const pines: Motif = (s) => {
  const { f, r } = s;
  const d = -s.side;
  const back = range([
    { x: s.at(s.in(0.58, 0.76)), h: s.in(150, 240), w: s.in(480, 640), p: 1.6 },
    { x: s.at(s.in(0.86, 1)), h: s.in(90, 170), w: 420, p: 1.6 },
  ], 560, s.seed + 1, 0.7);
  // Either a great tree standing at the edge of the sheet, or one hanging off a cliff over nothing.
  const cliff = s.rnd() < 0.42;
  const cy = s.in(500, 640);
  const crag = (x: number): number => {
    const u = (x - s.at(0)) * d;
    return cy + smooth(60, 240, u) * 520 + fbm1(x / 40, s.seed) * 22;
  };
  const pads: [number, number, number][] = [];
  const steps = [
    () => {
      f.ridge(back, { ink: 0.09, fade: 260, x0: Math.min(s.at(0.25), s.at(1.3)), x1: Math.max(s.at(0.25), s.at(1.3)), rough: 0.4, edge: 9 }, s.seed % 97);
      f.mist(s.at(0.75), 590, 560, 70, 0.9, s.seed % 31);
      if (cliff) f.ridge(crag, { ink: 0.24, fade: 620, x0: Math.min(s.at(-0.35), s.at(0.24)), x1: Math.max(s.at(-0.35), s.at(0.24)), rough: 1.25, edge: 4 }, s.seed % 61);
      f.commit(r, SUMI);
      if (cliff) cuts(s, crag, Math.min(s.at(0.01), s.at(0.1)), Math.max(s.at(0.01), s.at(0.1)), 14, 0.2);
    },
    () => {
      const root = cliff ? 0.05 : s.in(0.05, 0.1);
      const x = s.at(root);
      const y = cliff ? crag(x) + 24 : 1130;
      const ang = cliff ? (d > 0 ? s.in(-0.6, -0.3) : Math.PI + s.in(0.3, 0.6)) : -Math.PI / 2 + d * s.in(0.05, 0.24);
      const w = cliff ? s.in(19, 24) : s.in(28, 37);
      const p = grow(s, x, y, ang, { joints: cliff ? 5 : 7, seg: cliff ? 125 : 165, w, tip: 6, zig: cliff ? 0.42 : 0.3, drift: cliff ? d * s.in(0.4, 1) : 0, ink: 0.26, load: 0.6 }, (j) => {
        if (j.f < 0.28) return;
        const tip = j.f > 0.97;
        for (const out of tip ? [d, -d] : s.rnd() < 0.36 ? [d, -d] : s.rnd() < 0.72 ? [d] : [-d]) {
          // Limbs leave level and sag, the foliage lies on them in shelves.
          grow(s, j.x, j.y, out > 0 ? s.in(-0.42, 0.02) : Math.PI - s.in(-0.42, 0.02), {
            joints: 3, seg: (out === d ? 108 : 72) * (1.2 - j.f * 0.45), w: Math.min(13, j.w * 0.6), tip: 2.2, zig: 0.3, ink: 0.28, load: 0.66,
          }, (q) => {
            if (q.f > 0.5) pads.push([q.x + s.in(-14, 14), q.y - s.in(8, 20), s.in(54, 92) * (1.1 - j.f * 0.2)]);
          });
        }
      });
      // Bark: nested scales down the trunk.
      for (let k = 4; k < p.length - 8; k += 4) {
        const hw = p[k + 2]!;
        for (let j = 0; j < 2; j++) {
          const o = d * s.in(-0.75, 0.35) * hw;
          const g = s.in(4, 8) * (hw / 26 + 0.4);
          s.line([p[k]! + o - g, p[k + 1]! + s.in(-9, 9), 0.7, 0.8, p[k]! + o, p[k + 1]! + g, 1.6, 0.9, p[k]! + o + g, p[k + 1]! - 2, 0.7, 0.7], { ink: 0.22, fray: 0.2 });
        }
      }
    },
    () => {
      for (const [px, py, w] of pads) {
        f.paint(px - w * 1.3, py - w * 0.7, px + w * 1.3, py + w * 0.4, (u, v) => {
          const e = 1 - ((u - px) / (w * 1.2)) ** 2 - ((v - py + w * 0.16) / (w * 0.42)) ** 2;
          return 0.13 * smooth(0, 0.7, e + (cloud(u / 5, v / 5) - 0.5) * 1.1);
        });
      }
      f.commit(r, SUMI);
    },
  ];
  for (let part = 0; part < 6; part++) {
    steps.push(() => {
      for (let i = part; i < pads.length; i += 6) needles(s, pads[i]![0], pads[i]![1], pads[i]![2], 0.23);
    });
  }
  steps.push(() => birds(s, s.at(0.72), s.in(170, 240), 3, d, 0.34));
  return steps;
};

