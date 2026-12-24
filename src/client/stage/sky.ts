/** Weather: arrow-rain and lightning telegraphs, wind, drifting ash. */
import type { InkRenderer } from '../gfx/api.ts';
import { ARENA_H, ARENA_W } from '../../shared/constants.ts';
import { SUMI, VERMILION } from '../../shared/identity.ts';
import { hash } from '../../shared/rng.ts';
import { STRAIGHT, TAU, clamp01, lerp, pen, smooth } from './ink.ts';

const TOP = -135;

/** Arrows fall this far sideways per unit down. */
const LEAN = -0.19;

/** A volley is coming: slanted dry strokes gather in the sky over the ground it will hit. */
export function drawRain(r: InkRenderer, ticks: number, x: number, width: number, warn: number, time: number): void {
  if (ticks > warn || ticks <= 0 || width <= 0) return;
  const f = 1 - ticks / warn;
  // The cloud of it: one wide dry sweep above, as broad as the danger.
  pen.start();
  for (let i = 0; i <= 10; i++) {
    const q = i / 10;
    pen.to(x + 90 + (q - 0.5) * width * 1.1, -34 + Math.sin(q * 5 + time * 2) * 7, (9 + 21 * f) * Math.sin(Math.PI * (0.1 + q * 0.82)) + 2, 0.2 + 0.3 * f);
  }
  pen.draw(r, SUMI, 799, 0.25 + 0.5 * f, 'back', 0.6, 1);
  const n = Math.max(8, Math.round(width / 24));
  for (let i = 0; i < n; i++) {
    const born = hash(i, 71) * 0.6;
    const g = smooth(born, born + 0.38, f);
    if (g <= 0) continue;
    const px = x + 90 + ((i + hash(i, 72)) / n - 0.5) * width;
    const len = lerp(50, 300, g) * (0.55 + hash(i, 73) * 0.65);
    const y = -40 + hash(i, 74) * 70 + Math.sin(time * 40 + i * 3) * 3 * f;
    pen.start();
    pen.to(px, y, 1.2, 0.6);
    pen.to(px + LEAN * len * 0.4, y + len * 0.4, 2.4 + g * 1.9, 0.35 + g * 0.4);
    pen.to(px + LEAN * len, y + len, 0.7, 0.12);
    pen.draw(r, SUMI, 800 + i, 0.3 + 0.55 * g, 'back', 0.5, 0.9);
  }
}

/** A fountain of sparks is about to come up: heat drawn as wavering dry strokes off the bottom of the paper. */
export function drawFlare(r: InkRenderer, ticks: number, x: number, warn: number, time: number): void {
  if (ticks > warn || ticks <= 0) return;
  const f = 1 - ticks / warn;
  for (let i = 0; i < 9; i++) {
    const g = smooth(hash(i, 51) * 0.4, 0.6 + hash(i, 51) * 0.4, f);
    if (g <= 0) continue;
    const px = x + (i / 8 - 0.5) * 190;
    const len = (110 + hash(i, 52) * 230) * g;
    pen.start();
    for (let k = 0; k <= 7; k++) {
      const q = k / 7;
      pen.to(px + Math.sin(q * 5 - time * 9 + i * 2) * 13 * q + (px - x) * q * 0.3, ARENA_H + 26 - len * q, (5.5 * (1 - q) + 0.8) * (0.6 + 0.6 * g), 0.55 - 0.4 * q);
    }
    pen.draw(r, i % 3 === 1 ? VERMILION : SUMI, 850 + i, 0.35 + 0.5 * f, 'back', 0.8, 0.9);
  }
}

/** Lightning feels its way down before it strikes. */
export function drawOmen(r: InkRenderer, ticks: number, x: number, bottom: number, warn: number, time: number): void {
  if (ticks > warn || ticks <= 0) return;
  const f = 1 - ticks / warn;
  const beat = Math.floor(time * 14);
  // Cloud knotting up overhead.
  for (let i = 0; i < 6; i++) {
    const a = hash(i, 90) * TAU + time * (i % 2 ? 1.1 : -0.9);
    const rad = 60 + hash(i, 91) * 90;
    pen.start();
    for (let k = 0; k <= 9; k++) {
      const q = a + k * 0.36;
      pen.to(x + Math.cos(q) * rad * 1.7, TOP + 34 + Math.sin(q) * rad * 0.42, (7 + 12 * f) * Math.sin(Math.PI * (0.08 + k * 0.094)), 0.5);
    }
    pen.draw(r, SUMI, 820 + i, 0.2 + 0.5 * f, 'back', 0.8, 0.9);
  }
  // The leader: a hair of deadly ink, longer and surer every beat.
  const reach = lerp(TOP, bottom, smooth(0.05, 0.95, f));
  for (let s = 0; s < 2; s++) {
    pen.start();
    const n = 14;
    for (let k = 0; k <= n; k++) {
      const q = k / n;
      const y = lerp(TOP, reach, q);
      const wob = (hash(k + beat * 17, 93 + s) - 0.5) * (64 - 34 * f) * Math.sin(Math.PI * Math.min(1, q * 1.2));
      pen.to(x + wob, y, (1.5 + f * 3.4) * (1 - q * 0.62) * (0.7 + hash(k, beat) * 0.6), 0.8);
    }
    pen.draw(r, s ? SUMI : VERMILION, 840 + s, s ? 0.4 * f : 0.35 + 0.6 * f, s ? 'mid' : 'front', 0.6, 0.6);
  }
}

export interface Bolt {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  age: number;
  seed: number;
}

/** The strike: one slash of the fattest brush in the room, with side roots. */
export function drawBolt(r: InkRenderer, b: Bolt): void {
  const LIFE = 0.34;
  if (b.age > LIFE) return;
  const f = b.age / LIFE;
  const redraw = Math.floor(b.age * 18);
  const w = 24 * (1 - f) ** 1.4;
  const dx = b.x1 - b.x0;
  const dy = b.y1 - b.y0;
  const d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d;
  const ny = dx / d;
  const n = 11;
  const jag = (i: number): number => (i === 0 || i === n ? 0 : (hash(i + redraw * 31, b.seed) - 0.5) * 190 * (i % 2 ? 1 : 0.5));
  for (let i = 2; i < n; i += 2) {
    const q = i / n;
    const x = b.x0 + dx * q + nx * jag(i);
    const y = b.y0 + dy * q + ny * jag(i);
    const side = hash(i, b.seed + redraw) < 0.5 ? -1 : 1;
    const len = 70 + hash(i, b.seed + 3) * 170;
    pen.start();
    pen.to(x, y, w * 0.4, 0.9);
    pen.to(x + side * len * 0.5, y + len * 0.22, w * 0.26, 0.7);
    pen.to(x + side * len * 0.62, y + len * 0.6, w * 0.16, 0.5);
    pen.to(x + side * len, y + len, 0.6, 0.2);
    pen.draw(r, SUMI, 860 + i, 1 - f * 0.6, 'front', 0.6, 0.8);
  }
  pen.start();
  let px = b.x0;
  let py = b.y0;
  for (let i = 0; i <= n; i++) {
    const q = i / n;
    const x = b.x0 + dx * q + nx * jag(i);
    const y = b.y0 + dy * q + ny * jag(i);
    const wide = w * (0.55 + hash(i, b.seed + 5) * 0.7);
    const load = lerp(1, 0.35, f);
    if (i) for (const t of STRAIGHT) pen.to(lerp(px, x, t), lerp(py, y, t), wide * lerp(1, 0.8, t), load);
    px = x;
    py = y;
  }
  pen.draw(r, SUMI, 859, 1 - f * f, 'front', 0.6, 0.6);
}

export interface Wind {
  /** `force` -1..1: signed share of the stage's full gale. */
  update(force: number, dt: number): void;
  draw(r: InkRenderer, time: number): void;
}

/** Wind is only visible as the brush that follows it: long dry strokes, some ending in a curl. */
export function makeWind(): Wind {
  const N = 24;
  const x = new Float32Array(N);
  const y = new Float32Array(N);
  const len = new Float32Array(N);
  const age = new Float32Array(N).fill(9);
  const id = new Int32Array(N);
  let power = 0;
  let dir = 1;
  let serial = 1;
  const span = 1.5;

  return {
    update(force, dt) {
      const want = clamp01(Math.abs(force) * 1.6);
      power = lerp(power, want, clamp01(dt * 4));
      if (Math.abs(force) > 0.02) dir = Math.sign(force);
      for (let i = 0; i < N; i++) {
        age[i]! += dt / span;
        x[i]! += dir * (500 + 1500 * power) * dt;
        if (age[i]! < 1 || power < 0.04 || hash(serial, 5) > 0.35) {
          serial++;
          continue;
        }
        serial++;
        id[i] = serial;
        age[i] = -hash(serial, 6) * 0.4;
        len[i] = 380 + hash(serial, 1) * 620;
        y[i] = 60 + hash(serial, 2) * (ARENA_H - 160);
        x[i] = dir > 0 ? -500 + hash(serial, 3) * 1300 : ARENA_W + 500 - hash(serial, 3) * 1300;
      }
    },
    draw(r) {
      if (power < 0.03) return;
      for (let i = 0; i < N; i++) {
        const a = age[i]!;
        if (a <= 0 || a >= 1) continue;
        const s = id[i]!;
        const L = len[i]!;
        const show = Math.sin(Math.PI * a) * power;
        const curl = hash(s, 8) < 0.42;
        const w = 1.6 + hash(s, 9) ** 2 * 7.5;
        const bow = (hash(s, 10) - 0.5) * 60;
        pen.start();
        const n = 14;
        // From the tail to the head, so the frayed end trails.
        for (let k = 0; k <= n; k++) {
          const q = k / n;
          pen.to(
            x[i]! - dir * L * (1 - q),
            y[i]! + Math.sin(q * 4 + s) * 13 + bow * q * q,
            w * Math.sin(Math.PI * (0.08 + q * (curl ? 0.62 : 0.88))),
            lerp(0.2, 0.62, q),
          );
        }
        if (curl) {
          const ex = x[i]!;
          const ey = y[i]! + Math.sin(4 + s) * 13 + bow;
          const up = hash(s, 11) < 0.5 ? -1 : 1;
          const R = 20 + hash(s, 12) * 22;
          for (let k = 1; k <= 12; k++) {
            const th = (k / 12) * TAU * 0.86;
            const rr = R * (1 - k / 19);
            pen.to(ex + dir * Math.sin(th) * rr, ey + up * (R - Math.cos(th) * rr - (R - rr) * 0.4), w * (1 - k / 15), 0.55);
          }
        }
        pen.draw(r, SUMI, 900 + (s % 97), show * 0.82, i % 3 ? 'back' : 'front', 0.3, 0.9);
      }
    },
  };
}

/** Flakes of ash and paper lifted by the heat. Harmless, so never vermilion. */
export function drawAsh(r: InkRenderer, time: number, levelTop: number): void {
  for (let i = 0; i < 26; i++) {
    const speed = 60 + hash(i, 40) * 110;
    const loop = ARENA_H + 200;
    const y = ARENA_H + 60 - ((time * speed + hash(i, 41) * loop) % loop);
    if (y < levelTop) continue;
    const x = hash(i, 42) * ARENA_W + Math.sin(time * (0.6 + hash(i, 43)) + i) * 46;
    const a = time * (1.5 + hash(i, 44) * 3) + i;
    const s = 2 + hash(i, 45) * 4.5;
    const fade = smooth(0, 260, y - levelTop) * 0.5;
    pen.start();
    pen.to(x - Math.cos(a) * s, y - Math.sin(a) * s, s * 0.35, 0.7);
    pen.to(x, y, s * 0.6 * Math.abs(Math.cos(a * 0.7)) + 0.6, 0.7);
    pen.to(x + Math.cos(a) * s, y + Math.sin(a) * s, s * 0.25, 0.5);
    pen.draw(r, SUMI, 960 + i, fade, 'back', 0.5, 0.5);
  }
}
