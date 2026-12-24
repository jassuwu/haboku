/** Moon, storm, fire, emptiness, waves, bamboo and blossoms. */
import { SUMI } from '../../../shared/identity.ts';
import { TAU, clamp01, lerp, noise1, smooth } from '../ink.ts';
import { cloud } from './field.ts';
import { bambooLeaves, bambooStalk, birds, blossom, grow, leaf, limb, susuki, tuft } from './flora.ts';
import { range, water } from './land.ts';
import { GROUND, SPAN } from './scene.ts';
import type { Motif, Scene } from './scene.ts';

export const moon: Motif = (s) => {
  const { f, r } = s;
  const R = s.in(215, 255);
  const mx = s.at(s.in(0.24, 0.3));
  const my = s.in(230, 290);
  const q = s.seed % 211;
  const hills = range([
    { x: s.at(s.in(0.7, 0.8)), h: s.in(90, 130), w: 620, p: 1.7 },
    { x: s.at(s.in(0.2, 0.3)), h: s.in(60, 100), w: 560, p: 1.7 },
  ], 930, s.seed + 1, 0.6);
  return [
    () => {
      // 外隈: the moon is bare paper, the night is painted around it.
      f.paint(-240, -135, 2160, 1000, (x, y) => {
        const dx = x - mx;
        const dy = y - my;
        const e = Math.sqrt(dx * dx + dy * dy) - R - (cloud(q + x / 6, q + y / 6) - 0.5) * 3;
        if (e < -3) return 0;
        const n = cloud(q + x / 21, q + y / 11);
        const halo = Math.exp(-e / 250);
        return (0.24 * halo * (0.55 + n * 0.75) + 0.035 * n) * smooth(-2, 3, e) * smooth(1000, 520, y);
      });
      // A few banks of cloud drifting over its face.
      for (let i = 0; i < 4; i++) {
        const cy = my + lerp(-0.5, 0.95, i / 3) * R + s.in(-24, 24);
        const cx = mx + s.in(-170, 170);
        const rx = s.in(300, 520);
        const ry = s.in(16, 30);
        const t = s.in(0, 200);
        f.paint(cx - rx, cy - ry * 2.4, cx + rx, cy + ry * 2.4, (x, y) => {
          const u = (x - cx) / rx;
          const v = (y - cy) / ry - (cloud(t + x / 15, t) - 0.5) * 2.6;
          const e = 1 - u * u;
          return e <= 0 ? 0 : 0.15 * smooth(0, 0.6, e - Math.abs(v) * 0.6) * (0.5 + cloud(x / 12, y / 3) * 0.9);
        });
      }
      f.commit(r, SUMI);
    },
    () => {
      f.ridge(hills, { ink: 0.12, fade: 200, x0: -700, x1: 2620, rough: 0.35, edge: 8 }, s.seed % 89);
      f.commit(r, SUMI);
    },
    () => {
      const d = -s.side;
      for (let i = 0; i < 11; i++) susuki(s, s.at(s.in(0.005, 0.15)), GROUND + s.in(10, 60), s.in(300, 560), d, 0.27);
      for (let i = 0; i < 5; i++) tuft(s, s.at(s.in(0.0, 0.2)), GROUND + 50, 8, 170, d * 0.4, 0.2);
      for (let i = 0; i < 4; i++) susuki(s, s.at(s.in(0.9, 0.99)), GROUND + s.in(20, 60), s.in(190, 320), -d, 0.2);
    },
    () => {
      // A skein of geese crossing the disc.
      const x = mx - s.side * R * 0.25;
      birds(s, x, my + R * 0.1, 7, -s.side, 0.46);
    },
  ];
};

/** One roll of storm cloud: a dry, uneven curl thrown off a long line of wind. */
function roll(s: Scene, x: number, y: number, R: number, dir: number, ink: number): void {
  const pts: number[] = [];
  const turns = s.in(0.85, 1.35);
  const flat = s.in(0.42, 0.62);
  const tilt = s.in(-0.22, 0.22);
  const c = Math.cos(tilt);
  const w = R * s.in(0.07, 0.13);
  const tail = R * s.in(1.6, 4);
  const put = (px: number, py: number, hw: number, load: number): void => {
    pts.push(x + px * c - py * tilt, y + px * tilt + py * c, Math.max(0.8, hw), load);
  };
  // In along the wind, then round and into the eye.
  for (let i = 0; i < 9; i++) {
    const q = i / 9;
    put(-dir * tail * (1 - q), R * flat * (1 + Math.sin(q * 5 + s.seed) * 0.12), w * (0.15 + 0.7 * q), 0.16 + 0.2 * q);
  }
  for (let i = 0; i <= 20; i++) {
    const q = i / 20;
    const th = Math.PI / 2 - dir * q * turns * TAU;
    const rr = R * (1 - q * 0.78) * (1 + noise1(q * 5, s.seed + R) * 0.13);
    put(Math.cos(th) * rr * 1.2, Math.sin(th) * rr * flat, w * (0.85 + 0.35 * Math.sin(Math.PI * q)) * (1 - q * 0.55), 0.38 + 0.2 * q);
  }
  s.line(pts, { ink, fray: 1 });
}

export const storm: Motif = (s) => {
  const { f, r } = s;
  const q = s.seed % 173;
  const d = -s.side;
  const low = range([
    { x: s.at(0.02), h: 160, w: 560, p: 1.2 },
    { x: s.at(0.96), h: 90, w: 420, p: 1.3 },
  ], 1000, s.seed + 3, 1);
  return [
    () => {
      // Belly of the cloud: heavy over one shoulder, tearing into rags below.
      f.paint(-240, -135, 2160, 640, (x, y) => {
        const u = clamp01(((x - s.at(0)) * d) / SPAN);
        const hang = lerp(520, 170, smooth(0, 0.85, u));
        const n = cloud(q + x / 17 + cloud(q + y / 9, x / 30) * 14, q + y / 10);
        const e = (hang - y) / 300 + (n - 0.5) * 2.1;
        return 0.24 * smooth(0, 1.1, e) * (0.45 + 0.75 * n) * smooth(1, 0.8, u * 0.7 + 0.2);
      });
      f.commit(r, 0x15161a);
    },
    () => {
      for (let i = 0; i < 8; i++) {
        const u = i < 5 ? 0.04 + i * 0.085 + s.in(-0.03, 0.03) : s.in(0.45, 0.8);
        roll(s, s.at(u), i < 5 ? s.in(40, 300) * (1 - u) : s.in(20, 90), s.in(60, 130) * (1 - u * 0.4), s.rnd() < 0.7 ? d : -d, 0.2);
      }
    },
    () => {
      f.ridge(low, { ink: 0.2, fade: 220, x0: -700, x1: 2620, rough: 0.7, edge: 5 }, s.seed % 89);
      f.commit(r, SUMI);
      // Rain: long parallel strokes, all falling the same way.
      const slant = d * 0.34;
      for (let i = 0; i < 74; i++) {
        const u = s.rnd() ** 1.25;
        const x = s.at(u * 0.95);
        const y = s.in(150, 800);
        const len = s.in(110, 330);
        s.line([x, y, 0.7, 0.45, x + slant * len * 0.5, y + len * 0.5, 1.7, 0.34, x + slant * len, y + len, 0.5, 0.15], { ink: 0.15 * s.in(0.6, 1.2), fray: 0.9 });
      }
    },
    () => {
      // A tree that has been through this before.
      const x = s.at(0.06);
      const y = low(x) + 22;
      const X = (v: number): number => x + d * v;
      const p = limb(s, [X(0), y, X(10), y - 100, X(60), y - 190, X(150), y - 250, X(270), y - 270], 17, 2, 0.32);
      limb(s, [X(54), y - 180, X(120), y - 290, X(220), y - 330], 8, 1.2, 0.3);
      limb(s, [X(14), y - 110, X(90), y - 150, X(180), y - 160], 7, 1.2, 0.3);
      for (let k = 32; k < p.length; k += 4) {
        for (let i = 0; i < 3; i++) leaf(s, p[k]! + s.in(-12, 12), p[k + 1]! + s.in(-20, 8), (d > 0 ? 0 : Math.PI) + d * s.in(-0.55, 0.3), s.in(40, 100), s.in(1.6, 3.4), 0.22, d * s.in(-0.2, 0.3));
      }
      for (let i = 0; i < 11; i++) {
        const gx = s.at(s.in(0, 0.3));
        tuft(s, gx, low(gx) + 16, 6, 60, d * 1.5, 0.22);
      }
    },
  ];
};

export const fire: Motif = (s) => {
  const { f, r } = s;
  const q = s.seed % 157;
  const d = -s.side;
  const WARM = 0x2a1c14;
  /** A tongue of flame: a broad dry lick that rises, leans and whips over, with one wet edge. */
  const tongue = (x: number, y: number, h: number, dir: number, ink: number): void => {
    const kink = s.in(3.8, 5);
    const from = s.in(0.1, 0.7);
    const px = (t: number): number => x + (Math.sin(t * kink + from) - Math.sin(from)) * h * 0.13 * dir + dir * t ** 3 * h * 0.22;
    const body: number[] = [];
    const edge: number[] = [];
    for (let i = 0; i <= 13; i++) {
      const t = i / 13;
      const w = h * 0.105 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.14)) ** 0.9 * (1 - t * 0.5);
      body.push(px(t), y - t * h, Math.max(0.8, w), lerp(0.75, 0.16, t));
      edge.push(px(t) - dir * w * 0.95, y - t * h, Math.max(0.7, h * 0.012 * (1.1 - t)), lerp(0.8, 0.4, t));
    }
    s.line(body, { ink: ink * 0.55, color: WARM, fray: 1 });
    s.line(edge, { ink: ink * 1.15, color: WARM, fray: 0.6 });
  };
  return [
    () => {
      // Smoke climbing out of the corner and leaning across the sky.
      f.paint(-240, -135, 2160, 1215, (x, y) => {
        const v = clamp01((1215 - y) / 1350);
        const u = ((x - s.at(0)) * d) / SPAN;
        const warp = cloud(q + x / 26, q + y / 22);
        const axis = 0.06 + v * v * 0.42 + (cloud(q + 90, y / 13) - 0.5) * 0.16;
        const wide = 0.1 + v * 0.22;
        // Billows: folded noise gives each puff a dark rim and a pale crown.
        const n = cloud(q + x / 9 + warp * 34, q + y / 9 + warp * 20);
        const puff = 1 - Math.abs(n * 2 - 1);
        const e = 1 - ((u - axis) / wide) ** 2 + (warp - 0.5) * 2.2 + (n - 0.5) * 0.9;
        return e <= 0 ? 0 : 0.2 * smooth(0, 0.8, e) * (0.25 + 0.75 * puff * puff + 0.2 * n) * lerp(1.1, 0.5, v);
      });
      f.commit(r, WARM);
    },
    () => {
      for (let i = 0; i < 19; i++) {
        const near = i < 13;
        const u = near ? 0.0 + i * 0.021 + s.in(-0.012, 0.012) : 0.8 + (i - 13) * 0.036;
        const k = near ? 1 - u * 2.2 : 0.42;
        tongue(s.at(u), GROUND + s.in(20, 70), s.in(260, 620) * k + 60, s.rnd() < 0.78 ? d : -d, 0.24);
      }
    },
    () => {
      for (let i = 0; i < 44; i++) {
        const v = s.rnd();
        const x = s.at(0.06 + v * v * 0.5 + s.in(-0.12, 0.14));
        const y = lerp(960, 20, v);
        const a = s.in(-1, 1);
        const k = s.in(2, 6);
        s.line([x - k * Math.cos(a), y - k * Math.sin(a), 0.7, 0.7, x, y, k * 0.42, 0.9, x + k * Math.cos(a), y + k * Math.sin(a), 0.5, 0.6], { ink: s.in(0.14, 0.32), color: WARM, fray: 0.3 });
      }
    },
  ];
};

/** 円相: one breath, one circle. Everything else is left out. */
export const voidness: Motif = (s) => {
  const { f, r } = s;
  const R = s.in(430, 480);
  const cx = 960 + s.in(-50, 50);
  const cy = 530 + s.in(-20, 20);
  const from = s.in(1.7, 2.3);
  const dir = 1;
  return [
    () => {
      const pts: number[] = [];
      const n = 90;
      const sweep = TAU * s.in(0.91, 0.955);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const a = from + dir * sweep * t;
        const rr = R * (1 + noise1(t * 3.2, s.seed) * 0.022 - t * 0.045);
        const w = 40 * (0.62 + 0.5 * Math.sin(Math.PI * (0.2 + t * 0.62)) + noise1(t * 6, s.seed + 2) * 0.07) * (t < 0.03 ? 0.75 + t * 8 : 1) * (t > 0.86 ? lerp(1, 0.5, (t - 0.86) / 0.14) : 1);
        pts.push(cx + Math.cos(a) * rr * 1.03, cy + Math.sin(a) * rr, w, clamp01(lerp(0.95, 0.12, t ** 0.75) + noise1(t * 11, s.seed + 4) * 0.12));
      }
      s.line(pts, { ink: 0.24, fray: 1, wet: 0.35 });
    },
    () => {
      // Where the brush first touched, the water ran.
      const x = cx + Math.cos(from) * R * 1.03;
      const y = cy + Math.sin(from) * R;
      const q = s.seed % 131;
      f.paint(x - 130, y - 130, x + 130, y + 130, (u, v) => {
        const e = 1 - Math.hypot(u - x, (v - y) * 1.2) / 96 + (cloud(q + u / 9, q + v / 9) - 0.5) * 1.7;
        return e <= 0 ? 0 : 0.07 * smooth(0, 1, e);
      });
      f.commit(r, SUMI);
      for (let i = 0; i < 9; i++) {
        const a = from + s.in(-0.5, 0.35);
        const k = R + s.in(50, 170);
        r.splat({ x: cx + Math.cos(a) * k, y: cy + Math.sin(a) * k, r: s.in(1.5, 5), color: SUMI, ink: 0.22, wet: 0.3, seed: s.seed + i });
      }
    },
  ];
};

/** A breaking wave: nested curves that rise, lean and curl over, with claws of foam. */
function breaker(s: Scene, x: number, y: number, size: number, dir: number, ink: number): void {
  const at = (k: number, t: number): [number, number] => {
    // t 0..0.62 climbs the back of the wave, the rest curls in on itself.
    const inner = 1 - k * 0.085;
    if (t < 0.62) {
      const q = t / 0.62;
      return [x + dir * size * (-1.55 + 1.45 * q + k * 0.1 * (1 - q)), y - size * (1.02 * inner * q ** 2.3) + size * k * 0.052 * (1 - q)];
    }
    const q = (t - 0.62) / 0.38;
    const th = -Math.PI / 2 - 0.35 + q * (3.5 - k * 0.25);
    const rr = size * 0.37 * inner * (1 - q * 0.52);
    const ox = x + dir * size * (-0.1 + 0.37 * Math.sin(0.35) * inner);
    const oy = y - size * (1.02 * inner - 0.37 * Math.cos(0.35) * inner);
    return [ox + dir * Math.cos(th) * rr, oy + Math.sin(th) * rr];
  };
  // Weight of the water: broad pale strokes laid in first, along the same curves.
  for (const k of [1.2, 3.1, 5]) {
    const pts: number[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = (i / 16) * lerp(0.8, 0.62, k / 6);
      const [px, py] = at(k, t);
      pts.push(px, py, size * 0.075 * (0.7 + 0.5 * Math.sin(Math.PI * t)), lerp(0.25, 0.8, t));
    }
    s.line(pts, { ink: ink * 0.32, fray: 1, wet: 0.5 });
  }
  for (let k = 0; k < 7; k++) {
    const pts: number[] = [];
    const end = k === 0 ? 1 : lerp(0.92, 0.66, k / 6);
    const n = 30;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * end;
      const [px, py] = at(k, t);
      pts.push(px, py, (k === 0 ? 5.2 : 3.2 - k * 0.22) * (size / 300) * (0.35 + 0.8 * Math.sin(Math.PI * Math.min(1, (i / n) * 0.9 + 0.06))), lerp(0.4, 0.85, t) - k * 0.045);
    }
    s.line(pts, { ink: ink * (k ? 0.78 : 1.15), fray: 0.8 });
  }
  // Foam: claws hooking forward off the lip, in clumps, and the drops they throw.
  const unit = size / 300;
  for (let i = 0; i < 23; i++) {
    const t = lerp(0.5, 0.99, (i + s.rnd() * 0.8) / 23);
    const [px, py] = at(0, t);
    const [qx, qy] = at(0, Math.min(1, t + 0.012));
    const m = Math.hypot(qx - px, qy - py) || 1;
    const tx = (qx - px) / m;
    const ty = (qy - py) / m;
    const nx = ty * dir;
    const ny = -tx * dir;
    const len = size * s.in(0.05, 0.16) * (0.7 + 0.5 * Math.sin(i * 1.9));
    s.line([
      px - nx * 2, py - ny * 2, 4.2 * unit, 0.85,
      px + (nx * 0.5 + tx * 0.25) * len, py + (ny * 0.5 + ty * 0.25) * len, 3.4 * unit, 0.85,
      px + (nx * 0.72 + tx * 0.8) * len, py + (ny * 0.72 + ty * 0.8) * len, 2.4 * unit, 0.8,
      px + (nx * 0.4 + tx * 1.2) * len, py + (ny * 0.4 + ty * 1.2) * len, 0.8, 0.6,
    ], { ink: ink * s.in(0.8, 1.15), fray: 0.2 });
    for (let k = 0; k < 2; k++) {
      const far = len * s.in(1.2, 3.4);
      const side = s.in(-0.6, 1.4);
      const x1 = px + nx * far + tx * far * side;
      const y1 = py + ny * far + ty * far * side;
      const w = s.in(0.9, 3.4) * unit;
      s.line([x1, y1, w, 1, x1 + 1.5, y1 + 1.5, w * 0.9, 1], { ink: ink * 0.85, fray: 0 });
    }
  }
}

export const waves: Motif = (s) => {
  const { f, r } = s;
  const d = -s.side;
  const q = s.seed % 149;
  const fx = s.at(s.in(0.74, 0.8));
  const size = s.in(330, 480);
  const wx = s.at(s.in(0.17, 0.25));
  const wy = s.in(930, 985);
  return [
    () => {
      // Far away and very small: the mountain that does not care.
      const fuji = (x: number): number => {
        const u = Math.abs(x - fx) / 250;
        return 470 - 150 * Math.max(0, 1 - u) ** 1.55 - (u < 0.1 ? 0 : noise1(x / 20, s.seed) * 2);
      };
      f.paint(fx - 520, 180, fx + 520, 470, (x, y) => {
        const c = fuji(x);
        if (y > c) return y < c + 36 + noise1(x / 13, s.seed) * 11 ? 0 : 0.11 * smooth(480, 380, y) * smooth(250, 120, Math.abs(x - fx));
        const e = Math.hypot((x - fx) / 1.9, c - y);
        return 0.09 * Math.exp(-e / 90) * (0.6 + cloud(q + x / 10, q + y / 6) * 0.7);
      });
      f.paint(-240, 600, 2160, 1215, (x, y) => {
        const u = ((x - s.at(0)) * d) / SPAN;
        const top = 820 + smooth(0.05, 0.6, u) * 150 + Math.sin(x / 90) * 8;
        const n = cloud(q + x / 19, q + y / 7);
        return 0.15 * smooth(top - 10, top + 150, y) * (0.35 + n * 0.9) * smooth(1.05, 0.3, u);
      });
      f.commit(r, 0x161a20);
    },
    () => breaker(s, wx, wy, size, d, 0.25),
    () => {
      const more = 1 + Math.floor(s.rnd() * 3);
      for (let i = 0; i < more; i++) breaker(s, s.at(s.in(0.33, 0.42) + i * s.in(0.17, 0.24)), 1105 + i * 14, s.in(130, 215) * (1 - i * 0.2), d, 0.17);
      water(s, -200, 2120, 900, GROUND + 60, 30, 0.2);
      // Swells between the big ones, scale upon scale.
      for (let i = 0; i < 12; i++) {
        const x = s.at(s.in(0.45, 1));
        const y = s.in(960, GROUND + 40);
        const R = s.in(50, 100);
        for (let k = 0; k < 3; k++) {
          const pts: number[] = [];
          for (let j = 0; j <= 8; j++) {
            const a = Math.PI + (j / 8) * Math.PI;
            pts.push(x + Math.cos(a) * R * (1 - k * 0.24), y + Math.sin(a) * R * 0.5 * (1 - k * 0.24), 1.9 * Math.sin(Math.PI * (0.08 + j * 0.105)) + 0.3, 0.6);
          }
          s.line(pts, { ink: 0.14, fray: 0.6 });
        }
      }
      birds(s, s.at(0.55), s.in(80, 150), 4, d, 0.32);
    },
  ];
};

export const bamboo: Motif = (s) => {
  const { f, r } = s;
  const d = -s.side;
  const gale = s.rnd() < 0.35 ? s.in(90, 190) : 0;
  const near = [0.03, 0.09, 0.15, 0.225].slice(0, s.rnd() < 0.5 ? 3 : 4).map((u, i) => ({ x: s.at(u + s.in(-0.02, 0.02)), hw: s.in(11, 20) * (i === 3 ? 0.6 : 1), lean: d * (s.in(-20, 60) + gale) }));
  const steps = [
    () => {
      const q = s.seed % 139;
      // Mist between the stems, and the ghosts of stems further in.
      f.paint(-240, -135, 2160, 1215, (x, y) => {
        const u = ((x - s.at(0)) * d) / SPAN;
        const n = cloud(q + x / 24, q + y / 13);
        return 0.085 * smooth(0.42, 0.02, u) * smooth(0.25, 0.8, n) * smooth(1215, 900, y);
      });
      f.commit(r, SUMI);
      for (let i = 0; i < 7; i++) bambooStalk(s, s.at(s.in(0.0, 0.3)), GROUND + 90, -150, s.in(4, 8), d * s.in(-30, 60), 0.075);
    },
  ];
  for (const k of near) {
    steps.push(() => {
      const px = bambooStalk(s, k.x, GROUND + 90, -150, k.hw, k.lean, 0.2);
      for (let i = 0; i < 5; i++) {
        const y = s.in(-40, 620);
        const dir = s.rnd() < 0.62 ? d : -d;
        bambooLeaves(s, px(y) + dir * k.hw, y, dir, s.in(0.85, 1.35), 0.24);
      }
    });
  }
  steps.push(() => {
    // Leaves that have let go.
    for (let i = 0; i < 5; i++) leaf(s, s.at(s.in(0.3, 0.72)), s.in(40, 900), s.in(0.1, 1.2), s.in(40, 64), s.in(3.5, 5), 0.2, s.in(-0.4, 0.4));
  });
  return steps;
};

export const blossoms: Motif = (s) => {
  const { f, r } = s;
  const d = -s.side;
  const X = (v: number): number => s.at(0) + d * v;
  const paths: number[][] = [];
  // Rising from the side, or weeping from the top corner.
  const weep = s.rnd() < 0.4;
  const y0 = weep ? s.in(-90, 60) : s.in(330, 620);
  const aim = (a: number): number => (d > 0 ? a : Math.PI - a);
  const steps = [
    () => {
      const q = s.seed % 113;
      const my = weep ? 230 : y0 - 220;
      f.paint(-240, -135, 2160, 900, (x, y) => {
        const u = (x - s.at(0)) * d;
        const e = 1 - Math.hypot((u - 420) / 900, (y - my) / 430) + (cloud(q + x / 20, q + y / 14) - 0.5) * 1.1;
        return e <= 0 ? 0 : 0.075 * Math.min(1, e) ** 1.6;
      });
      f.commit(r, SUMI);
      // Old wood coming in from outside the sheet, crooked at every joint; young shoots going straight up.
      paths.push(grow(s, X(-60), y0, aim(weep ? s.in(0.25, 0.5) : s.in(-0.5, -0.28)), {
        joints: 7, seg: 176, w: s.in(23, 31), tip: 2, zig: 0.36, drift: d * (weep ? 0.5 : 0.16), ink: 0.3, load: 0.6,
      }, (j) => {
        if (j.f > 0.9) return;
        const up = s.rnd() < 0.5 ? -1 : 1;
        paths.push(grow(s, j.x, j.y, j.ang + d * up * s.in(0.6, 1.05), { joints: 4, seg: 108 * (1.25 - j.f * 0.5), w: Math.max(3, j.w * 0.48), tip: 1.1, zig: 0.36, drift: weep ? d * 0.5 : 0, ink: 0.29 }));
        if (s.rnd() < 0.55) paths.push(grow(s, j.x, j.y, -Math.PI / 2 + s.in(-0.3, 0.3), { joints: 3, seg: 78, w: Math.max(2.4, j.w * 0.3), tip: 0.8, zig: 0.12, ink: 0.27 }));
      }));
      // The bough was drawn last but bears the most.
      paths.unshift(paths.pop()!);
    },
  ];
  for (let part = 0; part < 6; part++) {
    steps.push(() => {
      for (let i = 0; i < 14; i++) {
        const p = paths[i % 4 === 0 ? 0 : (part * 14 + i) % paths.length]!;
        const k = Math.floor(lerp(0.25, 0.99, s.rnd()) * (p.length / 4 - 1)) * 4;
        const x = p[k]! + s.in(-26, 26);
        const y = p[k + 1]! + s.in(-28, 22);
        if (s.rnd() < 0.74) blossom(s, x, y, s.in(20, 34), 0.115);
        else s.line([x, y, 3.4, 0.9, x + s.in(-3, 3), y - 6, 2.4, 1], { ink: 0.26, fray: 0.1 });
      }
    });
  }
  steps.push(() => {
    // Petals on the wind, all the way across the empty side.
    for (let i = 0; i < 34; i++) {
      const t = s.rnd();
      const x = X(500 + t * 1800);
      const y = lerp(260, 1080, t) + s.in(-190, 190);
      const a = s.rnd() * TAU;
      const k = s.in(4, 8);
      s.line([x, y, 1, 0.8, x + Math.cos(a) * k, y + Math.sin(a) * k, k * 0.42, 0.9, x + Math.cos(a) * k * 2, y + Math.sin(a) * k * 2, 0.8, 0.8], { ink: s.in(0.12, 0.24), fray: 0 });
    }
  });
  return steps;
};
