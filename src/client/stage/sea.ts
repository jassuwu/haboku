/** The ink sea: a live height field with brushed crests on it. */
import type { InkRenderer } from '../gfx/api.ts';
import { PAPER, ARENA_H } from '../../shared/constants.ts';
import { PAPER_COLOR, SUMI } from '../../shared/identity.ts';
import { hash } from '../../shared/rng.ts';
import { cloud, getField } from './backdrop/field.ts';
import { clamp01, lerp, pen, smooth } from './ink.ts';

const N = 121;
const DX = PAPER.w / (N - 1);
const SEA = 0x1d1b1b;
const BOTTOM = PAPER.y + PAPER.h;

export interface Sea {
  /** `rough` 0..1: how high the waves run. */
  update(level: number, rough: number, dt: number, time: number): void;
  /** Something fell in. `size` ~ 1 for a body. */
  splash(x: number, size: number): void;
  surface(x: number): number;
  /** `rise` 0..1 brings the sea in from below during the intro. */
  draw(r: InkRenderer, rise: number, time: number): void;
  bake(r: InkRenderer): void;
  reset(): void;
}

export function makeSea(): Sea {
  const h = new Float32Array(N);
  const v = new Float32Array(N);
  const surf = new Float32Array(N);
  let base = 0;
  let calm = 1;
  let acc = 0;
  let sink = 0;

  const surface = (x: number): number => {
    const q = (x - PAPER.x) / DX;
    const i = q < 0 ? 0 : q > N - 2 ? N - 2 : q | 0;
    const f = clamp01(q - i);
    return surf[i]! + (surf[i + 1]! - surf[i]!) * f + sink;
  };

  let clock = 0;

  const ripplePath = (x0: number, x1: number, depth: number, w: number, load: number, lift: number): void => {
    const n = Math.max(6, Math.round((x1 - x0) / 34));
    const damp = Math.exp(-depth / 120);
    pen.start();
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const x = lerp(x0, x1, f);
      const s = surface(x);
      const y = base + sink + (s - base - sink) * damp + depth + Math.sin(x * 0.02 + depth) * lift * 0.6;
      pen.to(x, y, w * Math.sin(Math.PI * (0.06 + f * 0.9)) ** 0.7, load * lerp(1, 0.55, f));
    }
  };

  /** The lip of the water: overlapping arm-long strokes riding the surface. */
  const crest = (i: number): void => {
    const step = 300;
    const x0 = PAPER.x - 40 + i * step + hash(i, 3) * 60;
    const x1 = x0 + step * (1.12 + hash(i, 4) * 0.5);
    const n = 14;
    pen.start();
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      const x = lerp(x0, x1, f);
      const slope = surface(x + 14) - surface(x - 14);
      const w = (5.5 + Math.abs(slope) * 0.22) * Math.sin(Math.PI * (0.1 + f * 0.86)) ** 0.6;
      pen.to(x, surface(x) + w * 0.4, w, lerp(1, 0.5, f * f));
    }
  };

  /** Rows of current under the surface in bare paper, closer together near the top. */
  const currents = (r: InkRenderer, alpha: number): void => {
    for (let row = 0; row < 5; row++) {
      const depth = 20 + row * 24 + row * row * 9;
      if (base + depth > BOTTOM) break;
      const gap = 330 + row * 60;
      const drift = (row % 2 ? -1 : 1) * (16 + row * 5) * clock;
      const count = Math.ceil(PAPER.w / gap) + 1;
      const off = ((drift % gap) + gap) % gap;
      const wrap = Math.floor(drift / gap);
      for (let i = 0; i < count; i++) {
        const id = i - wrap;
        const x0 = PAPER.x + off + (i - 1) * gap + hash(id, row) * 120;
        const x1 = x0 + gap * (0.38 + hash(id, row + 9) * 0.42);
        const at = depth + hash(id, row + 5) * 14;
        ripplePath(x0, x1, at, 2.6 - row * 0.28 + hash(id, row + 3) * 1.6, 0.8 - row * 0.09, 7 - row);
        pen.draw(r, PAPER_COLOR, 700 + row * 40 + (((id % 20) + 20) % 20), alpha * 0.62 * Math.exp(-at / 210), 'front', 0.3, 0.7, true);
      }
    }
  };

  return {
    surface,
    reset() {
      h.fill(0);
      v.fill(0);
      acc = 0;
    },
    splash(x, size) {
      const c = (x - PAPER.x) / DX;
      for (let i = 1; i < N - 1; i++) {
        const d = i - c;
        v[i]! += 620 * size * Math.exp(-(d * d) / 2.6) - 250 * size * Math.exp(-((Math.abs(d) - 3.4) ** 2) / 2.2);
      }
    },
    update(level, rough, dt, time) {
      base = level;
      clock = time;
      calm = lerp(calm, rough, clamp01(dt * 2));
      acc += Math.min(dt, 0.05);
      while (acc >= 1 / 120) {
        acc -= 1 / 120;
        for (let i = 1; i < N - 1; i++) v[i]! += ((h[i - 1]! + h[i + 1]! - 2 * h[i]!) * 900 - h[i]! * 5) / 120;
        for (let i = 1; i < N - 1; i++) {
          v[i]! *= 0.988;
          h[i]! += v[i]! / 120;
        }
      }
      for (let i = 0; i < N; i++) {
        const x = i * DX;
        const swell = Math.sin(x * 0.0061 + time * 1.05) * 9 + Math.sin(x * 0.0137 - time * 1.6 + 1.3) * 5.5;
        const chop = Math.sin(x * 0.031 + time * 2.7) * 2.6 + Math.sin(x * 0.053 - time * 3.4) * 1.3;
        surf[i] = base + (swell + chop) * lerp(0.45, 1.5, calm) + h[i]!;
      }
    },
    draw(r, rise, time) {
      if (base > BOTTOM + 40) return;
      clock = time;
      sink = (1 - smooth(0, 1, rise)) * (ARENA_H * 0.35);
      r.sea(surface, SEA, 0.93 * smooth(0, 0.3, rise));
      for (let i = 0; i < 9; i++) {
        crest(i);
        pen.draw(r, SUMI, 600 + i, rise, 'front', 0.35, 0.5);
      }
      currents(r, rise);
      sink = 0;
    },
    bake(r) {
      if (base > BOTTOM) return;
      const f = getField();
      f.along(surface, BOTTOM + 200, (x, y, t) => {
        // Streaks lying flat in the water, paler near the surface where the light gets in.
        const streak = cloud(x / 60, y / 2.2);
        const deep = clamp01(t / 260);
        return (0.8 + 0.12 * deep) * lerp(1, 0.55, smooth(0.5, 0.72, streak) * (1 - deep * 0.6)) * clamp01(t / 5);
      });
      f.commit(r, SEA);
      while (f.work(1000));
      for (let i = 0; i < 9; i++) {
        crest(i);
        pen.bake(r, SUMI, 600 + i, 1, 0.5);
      }
    },
  };
}
