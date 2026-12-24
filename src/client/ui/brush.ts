/**
 * The UI's own small brush. Every line, ring, seal and torn edge in the interface is painted here once at
 * start-up, per pixel, and handed to CSS as an alpha mask, so a mark can take any ink colour and be "drawn
 * on" with clip-path without touching a canvas again.
 */
import { rngFloat, rngNext } from '../../shared/rng.ts';

const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function step(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
const cell = (x: number, y: number, s: number) => rngFloat(rngNext((x * 374761393 + y * 668265263 + s * 1274126177) | 0));

/** Value noise in 0..1. */
function noise(x: number, y: number, s: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  return mix(mix(cell(ix, iy, s), cell(ix + 1, iy, s), fx), mix(cell(ix, iy + 1, s), cell(ix + 1, iy + 1, s), fx), fy);
}

export interface Hand {
  seed: number;
  /** Length of the stroke measured in brush half-widths. */
  len: number;
  /** Dryness at the start and end: below 0.1 solid, 0.5 half gone, 0.7 a few hairs. */
  dry: [number, number];
  /** Half-width along the stroke, 0..1. */
  press(t: number): number;
}

/** Ink at `t` along the stroke and `u` across it (-1..1 = the full brush). */
function ink(t: number, u: number, o: Hand, soft: number): number {
  if (t < 0 || t > 1) return 0;
  const cap = 1.1 / o.len;
  const w = o.press(t) * (t < cap ? Math.sqrt(1 - (1 - t / cap) ** 2) : 1);
  if (w < 0.02) return 0;
  const side = u < 0 ? 7 : 31;
  const edge = 1 - 0.14 * noise(t * o.len * 0.7, side, o.seed) - 0.08 * noise(t * o.len * 3.1, side, o.seed + 1);
  const v = u / w;
  const d = Math.abs(v);
  let a = 1 - step(edge - soft / w, edge + soft / w, d);
  if (a <= 0) return 0;
  // Bristles leave the paper at different moments.
  a *= 1 - step(0.02, 0.07, t - (1 - 1.7 * (noise(v * 7, 3, o.seed + 2) * (0.6 + o.dry[1])) / o.len - 0.05));
  const hair = 0.62 * noise(t * o.len * 0.16, v * 9, o.seed + 3) + 0.38 * noise(t * o.len * 0.5, v * 21, o.seed + 4);
  const dry = mix(o.dry[0], o.dry[1], t * t * (1.6 - 0.6 * t)) + 0.1 * d * d;
  return a * step(dry - 0.09, dry + 0.09, hair);
}

export function paint(w: number, h: number, at: (x: number, y: number) => number): Promise<string> {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const im = g.createImageData(w, h);
  const px = new Uint32Array(im.data.buffer);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) px[i] = (Math.round(clamp(at(x + 0.5, y + 0.5)) * 255) << 24) >>> 0;
  g.putImageData(im, 0, 0);
  return toUrl(c);
}

export const toUrl = (c: HTMLCanvasElement): Promise<string> =>
  new Promise((ok) => c.toBlob((b) => ok(b ? `url(${URL.createObjectURL(b)})` : 'none')));

// ---------------------------------------------------------------- marks

type Press = Hand['press'];
/** Lean in, lift, settle, leave. */
const written: Press = (t) => 0.62 + 0.3 * (1 - t) ** 3 + 0.16 * Math.sin(t * 5.2 - 1.1) - 0.3 * step(0.86, 1, t);
const slash: Press = (t) => 0.95 - 0.62 * t;
const even: Press = (t) => 0.8 + 0.1 * Math.sin(t * 9) - 0.25 * step(0.9, 1, t);

function line(w: number, h: number, seed: number, dry: [number, number], press: Press, bow = 0.12): Promise<string> {
  const half = h * 0.4;
  const o: Hand = { seed, dry, press, len: w / half };
  return paint(w, h, (x, y) => {
    const t = (x - 3) / (w - 6);
    const mid = h / 2 + (noise(t * 2.4, 1, seed + 9) - 0.5) * h * bow * 2;
    return ink(t, (y - mid) / half, o, 0.9 / half);
  });
}

function ring(size: number, seed: number, dry: [number, number], thick: number, gap: number, press: Press): Promise<string> {
  const c = size / 2;
  const half = size * thick;
  const base = c - half - 3;
  const o: Hand = { seed, dry, press, len: (base * Math.PI * 2) / half };
  const from = 0.62 + 0.1 * noise(seed, 5, 1);
  return paint(size, size, (x, y) => {
    const dx = x - c;
    const dy = y - c;
    const r = Math.hypot(dx, dy);
    if (r < base * 0.75) return 0;
    let turn = Math.atan2(dy, dx) / (Math.PI * 2) - from;
    turn -= Math.floor(turn);
    // One turn and a little more, so the end can overshoot the beginning on a tighter circle.
    let a = 0;
    for (let k = 0; k < 2; k++) {
      const t = (turn + k) / (1 - gap);
      if (t > 1) break;
      const R = base * (0.985 - 0.05 * t + 0.045 * (noise(t * 3.2, 2, seed + 5) - 0.5));
      a = Math.max(a, ink(t, (r - R) / half, o, 0.9 / half));
    }
    return a;
  });
}

/** Four quick strokes around whatever has focus, sized for border-image. */
function frame(size: number, seed: number): Promise<string> {
  const half = 5.5;
  const sides = [0, 1, 2, 3].map((i): Hand => ({ seed: seed + i * 7, dry: [0.02, 0.3], press: even, len: size / half }));
  return paint(size, size, (x, y) => {
    const m = 8;
    let a = 0;
    for (let i = 0; i < 4; i++) {
      const along = i === 0 ? x : i === 1 ? y : i === 2 ? size - x : size - y;
      const across = i === 0 ? y : i === 1 ? size - x : i === 2 ? size - y : x;
      a = Math.max(a, ink((along - 2) / (size - 6), (across - m) / half, sides[i]!, 0.16));
    }
    return a;
  });
}

/** Solid, rough-edged block: small stamps, key caps, the ground of a seal. */
function block(x: number, y: number, w: number, h: number, seed: number, rough: number): number {
  const e = Math.min(x, w - x, y, h - y);
  const k = 2 + rough * (0.9 * noise(x / 13, y / 13, seed) + 0.5 * noise(x / 4, y / 4, seed + 1));
  const cx = Math.min(x, w - x);
  const cy = Math.min(y, h - y);
  const corner = Math.max(0, rough * 1.9 - cx) + Math.max(0, rough * 1.9 - cy);
  let a = step(k - 0.8, k + 0.8, e - (cx < rough * 1.9 && cy < rough * 1.9 ? corner * 0.32 : 0));
  // Paste that missed the paper: a few pinholes, thicker toward one edge.
  const hole = noise(x / 3.1, y / 3.1, seed + 3) * 0.75 + noise(x / 26, y / 26, seed + 4) * 0.45;
  a *= 1 - 0.9 * step(0.93, 1.04, hole);
  return a * (0.9 + 0.1 * noise(x / 40, y / 40, seed + 5));
}

/** A small torn slip, no pinholes: only the rim is rough. */
function torn(x: number, y: number, w: number, h: number): number {
  const e = Math.min(x, w - x, y, h - y);
  return step(-0.7, 0.7, e - 1.5 - 3.4 * noise(x / 19, y / 19, 40) - 1.6 * noise(x / 4, y / 4, 41));
}

/** Everything ui.css refers to as var(--...). Resolves once the first FIRST are there: what the title needs. */
const FIRST = 6;
export async function paintMarks(set: (name: string, url: string) => void): Promise<void> {
  const jobs: [string, () => Promise<string>][] = [
    ['tear-top', () => tear('top')],
    ['grain', grain],
    ['line-a', () => line(760, 34, 11, [0.06, 0.5], written)],
    ['line-b', () => line(760, 34, 23, [0.02, 0.44], written)],
    ['dash-a', () => line(230, 30, 31, [0.02, 0.4], written)],
    ['dash-b', () => line(230, 30, 47, [0.05, 0.46], written)],
    ['ring-a', () => ring(220, 3, [0.05, 0.52], 0.04, 0.05, slash)],
    ['ring-b', () => ring(220, 17, [0.1, 0.55], 0.036, -0.06, slash)],
    ['ring-c', () => ring(360, 29, [0.02, 0.6], 0.06, 0.09, slash)],
    ['strike', () => line(240, 52, 61, [0.02, 0.56], slash, 0.05)],
    ['frame', () => frame(120, 71)],
    ['stamp', () => paint(56, 56, (x, y) => block(x, y, 56, 56, 5, 4))],
    ['cap', () => paint(150, 76, (x, y) => block(x, y, 150, 76, 8, 5))],
    ['sheetlet', () => paint(420, 120, (x, y) => torn(x, y, 420, 120))],
    ['tear-side', () => tear('side')],
  ];
  await Promise.all(jobs.splice(0, FIRST).map(async ([name, make]) => set(name, await make())));
  void Promise.all(jobs.map(async ([name, make]) => set(name, await make())));
}

// ---------------------------------------------------------------- paper

/** The deckled edge of a torn sheet: loose pale fibres past the tear, a dry shadow line under them. */
function tear(kind: 'top' | 'side'): Promise<string> {
  const len = 1800;
  const deep = 34;
  const c = document.createElement('canvas');
  c.width = kind === 'top' ? len : deep;
  c.height = kind === 'top' ? deep : len;
  const g = c.getContext('2d')!;
  // Drawn as a top edge; the side edge is the same tear on its side, paper to the left.
  if (kind === 'side') g.setTransform(0, 1, -1, 0, deep, 0);
  const at = (x: number) => 9 + 9 * noise(x / 90, 1, 3) + 5 * noise(x / 21, 2, 3) + 2.4 * noise(x / 5, 3, 3);
  const edge = (dy: number) => {
    g.beginPath();
    g.moveTo(-4, deep + 4);
    for (let x = -4; x <= len + 4; x += 2) g.lineTo(x, at(x) + dy);
    g.lineTo(len + 4, deep + 4);
    g.closePath();
  };
  edge(-1.6);
  g.fillStyle = 'rgba(58,44,28,.42)';
  g.fill();
  edge(0);
  g.fillStyle = '#fffaf0';
  g.fill();
  g.strokeStyle = '#fffaf0';
  g.lineWidth = 0.7;
  g.beginPath();
  for (let i = 0; i < 520; i++) {
    const x = cell(i, 1, 9) * len;
    const l = 1 + 6 * cell(i, 2, 9) ** 4;
    const s = (cell(i, 3, 9) - 0.5) * 13;
    g.moveTo(x, at(x) + 1);
    g.lineTo(x + s, at(x) - l);
  }
  g.stroke();
  g.beginPath();
  g.moveTo(-4, deep + 4);
  for (let x = -4; x <= len + 4; x += 2) g.lineTo(x, at(x) + 3 + 5 * noise(x / 34, 5, 4) + 2 * noise(x / 6, 6, 4));
  g.lineTo(len + 4, deep + 4);
  g.fillStyle = '#f7efdd';
  g.fill();
  return toUrl(c);
}

/** Kozo fibres, barely there. */
function grain(): Promise<string> {
  const n = 420;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 260; i++) {
    const x = cell(i, 11, 2) * n;
    const y = cell(i, 12, 2) * n;
    const a = cell(i, 13, 2) * Math.PI * 2;
    const l = 8 + 34 * cell(i, 14, 2);
    const dark = cell(i, 15, 2) < 0.55;
    g.strokeStyle = dark ? 'rgba(120,96,62,.065)' : 'rgba(255,255,255,.4)';
    g.lineWidth = 0.5 + 0.6 * cell(i, 16, 2);
    for (const [ox, oy] of [[0, 0], [n, 0], [0, n], [-n, 0], [0, -n]] as const) {
      g.beginPath();
      g.moveTo(x + ox, y + oy);
      g.quadraticCurveTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l, x + ox + Math.cos(a + 0.7) * l * 1.5, y + oy + Math.sin(a + 0.7) * l * 1.5);
      g.stroke();
    }
  }
  return toUrl(c);
}

// ---------------------------------------------------------------- seals

const seals = new Map<string, Promise<string>>();

/**
 * A carved seal: characters left as bare paper in a block of paste. 1 to 4 characters, set the way seals are,
 * top to bottom and right to left.
 */
export function sealMask(k: string): Promise<string> {
  let p = seals.get(k);
  if (!p) seals.set(k, (p = carve(k)));
  return p;
}

async function carve(k: string): Promise<string> {
  const n = 232;
  await document.fonts.load('100px "Yuji Boku"', k).catch(() => undefined);
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const ch = [...k];
  const rows = ch.length === 1 ? 1 : 2;
  const cols = ch.length > 2 ? 2 : 1;
  const pad = 21;
  const cw = (n - pad * 2) / cols;
  const rh = (n - pad * 2) / rows;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  ch.forEach((t, i) => {
    // Measure the ink, not the em box, and stretch it to fill its field like a carver would.
    g.font = '100px "Yuji Boku", serif';
    const m = g.measureText(t);
    const iw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const ih = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const gapY = rows > 1 ? 5 : 0;
    const s = Math.min(cw / iw, (rh - gapY) / ih);
    const sx = Math.min((cw / iw) * 1, s * 1.35);
    const sy = Math.min((rh - gapY) / ih, s * 1.2);
    const col = cols - 1 - Math.floor(i / rows);
    g.save();
    g.translate(pad + cw * (col + 0.5), pad + rh * ((i % rows) + 0.5));
    g.scale(sx, sy);
    g.lineWidth = (rows > 1 ? 2.2 : 3.6) / Math.sqrt(sx * sy);
    const ox = (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
    const oy = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    g.fillText(t, ox, oy);
    g.strokeText(t, ox, oy);
    g.restore();
  });
  const text = g.getImageData(0, 0, n, n).data;
  const seed = k.codePointAt(0)! % 997;
  return paint(n, n, (x, y) => {
    const t = text[((y | 0) * n + (x | 0)) * 4 + 3]! / 255;
    const bite = 0.5 + 0.34 * (noise(x / 5, y / 5, seed + 8) - 0.5);
    return block(x, y, n, n, seed, 7) * (1 - step(bite - 0.25, bite + 0.25, t));
  });
}
