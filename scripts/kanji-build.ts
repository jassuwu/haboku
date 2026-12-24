/**
 * Builds src/shared/kanji/data.ts from KanjiVG (https://github.com/KanjiVG/kanjivg, CC BY-SA 3.0).
 *
 *   node scripts/kanji-build.ts [extra characters]
 *
 * KanjiVG gives the skeleton: stroke order, centrelines, and a stroke type. This script adds
 * the hand: where the brush presses, thins, turns, flicks and leaves the paper.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { WEAPONS } from '../src/shared/weapons.ts';
import { SEALS } from '../src/shared/identity.ts';
import { TEXT } from '../src/shared/levels/text.ts';
import { EMOTES } from '../src/client/ui/api.ts';
import { encode } from '../src/shared/kanji/codec.ts';

const KILLS = '殴蹴斬突撃爆焼雷落投龍朱溺潰鎖';
const WORDS =
  '破墨始戦勝敗一二三四五六七八九十本相打勝負終最後回目見切王者筆待合場引分' +
  '之印局第力生人数準備完了開閉入出友達部屋名前強弱中決全滅生死再無夢血百千万零初段先次速遅休止正';
const HIRAGANA = Array.from({ length: 0x3093 - 0x3041 + 1 }, (_, i) => String.fromCodePoint(0x3041 + i)).join('') + 'ー';

// ------------------------------------------------------------------ source

const CACHE = new URL('../node_modules/.cache/kanjivg/', import.meta.url);
const OUT = new URL('../src/shared/kanji/data.ts', import.meta.url);

async function svg(ch: string): Promise<string | null> {
  const name = `${ch.codePointAt(0)!.toString(16).padStart(5, '0')}.svg`;
  const file = new URL(name, CACHE);
  const hit = await readFile(file, 'utf8').catch(() => null);
  if (hit) return hit;
  const res = await fetch(`https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji/${name}`);
  if (!res.ok) return null;
  const text = await res.text();
  await writeFile(file, text);
  return text;
}

interface Raw {
  type: string;
  /** Dense x,y in the 0..1 box, evenly spaced by STEP. */
  p: number[][];
}

const BOX = 109;
const STEP = 0.004;

function flatten(d: string): number[][] {
  const tok = d.match(/[a-zA-Z]|-?(?:\d+\.\d*|\.\d+|\d+)(?:e-?\d+)?/g)!;
  const out: number[][] = [];
  let i = 0, cmd = '', x = 0, y = 0, px = 0, py = 0;
  const num = () => Number(tok[i++]);
  const curve = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    for (let k = 1; k <= 48; k++) {
      const t = k / 48, u = 1 - t;
      out.push([
        u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
        u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
      ]);
    }
    px = x2; py = y2; x = x3; y = y3;
  };
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i]!)) cmd = tok[i++]!;
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (cmd.toLowerCase()) {
      case 'm': x = px = ox + num(); y = py = oy + num(); out.push([x, y]); cmd = rel ? 'l' : 'L'; break;
      case 'l': { const nx = ox + num(), ny = oy + num(); curve(x, y, nx, ny, nx, ny); break; }
      case 'c': curve(ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()); break;
      case 's': curve(2 * x - px, 2 * y - py, ox + num(), oy + num(), ox + num(), oy + num()); break;
      default: throw new Error(`path command ${cmd}`);
    }
  }
  return resample(out.map(([a, b]) => [a! / BOX, b! / BOX]), STEP);
}

function resample(p: number[][], step: number): number[][] {
  const len = arclen(p);
  const total = len[len.length - 1]!;
  const n = Math.max(4, Math.round(total / step));
  const out: number[][] = [];
  let j = 0;
  for (let i = 0; i <= n; i++) {
    const s = (total * i) / n;
    while (j < p.length - 2 && len[j + 1]! < s) j++;
    const t = Math.min(1, (s - len[j]!) / Math.max(1e-9, len[j + 1]! - len[j]!));
    out.push([p[j]![0]! + (p[j + 1]![0]! - p[j]![0]!) * t, p[j]![1]! + (p[j + 1]![1]! - p[j]![1]!) * t]);
  }
  return out;
}

function arclen(p: number[][]): number[] {
  const len = [0];
  for (let i = 1; i < p.length; i++) len.push(len[i - 1]! + Math.hypot(p[i]![0]! - p[i - 1]![0]!, p[i]![1]! - p[i - 1]![1]!));
  return len;
}

// ------------------------------------------------------------------ the hand

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const bell = (d: number, r: number) => Math.exp(-(d * d) / (r * r));

/** How a stroke leaves the paper. */
type End = 'tome' | 'hane' | 'harai' | 'foot' | 'dot';
const ENDS: Record<string, End> = {
  '㇐': 'tome', '㇑': 'tome', '㇕': 'tome', '㇄': 'tome', '㇗': 'tome', '㇅': 'tome', '㇛': 'tome', '㇜': 'tome', '㇞': 'tome', '㇍': 'tome', '㇊': 'harai',
  '㇆': 'hane', '㇚': 'hane', '㇖': 'hane', '㇉': 'hane', '㇟': 'hane', '㇂': 'hane', '㇃': 'hane', '㇈': 'hane', '㇁': 'hane', '㇌': 'hane', '㇙': 'hane',
  '㇒': 'harai', '㇓': 'harai', '㇇': 'harai', '㇀': 'harai', '㇋': 'harai',
  '㇏': 'foot', '㇔': 'dot',
};

/** Characters whose last vertical is a hanging needle (懸針): it leaves the paper in a point. */
const NEEDLE = new Set('十中斬拳引半年千車串平川');

/** Body weight of a pure horizontal. */
const LEAN = 0.58;
const HW = 0.055; // default brush half-width as a fraction of the box; only used to keep edges aligned

interface Pressed {
  /** x, y, w */
  p: number[][];
  /** Arclengths where the brush does something: denser sampling around these. */
  events: number[];
}

function press(raw: Raw, o: { isLast: boolean; kana: boolean; needle: boolean; rand: number }): Pressed {
  let p = raw.p.map((q) => [...q]);
  let s = arclen(p);
  let L = s[s.length - 1]!;

  // Direction, measured over a small window so KanjiVG's rounded corners still read as corners.
  const win = 5;
  const heading = (i: number, side: -1 | 1) => {
    const a = clamp(i, 0, p.length - 1), b = clamp(i + side * win, 0, p.length - 1);
    return Math.atan2((p[b]![1]! - p[a]![1]!) * side, (p[b]![0]! - p[a]![0]!) * side);
  };
  const turn = (i: number) => {
    const d = Math.abs(heading(i, 1) - heading(i, -1));
    return d > Math.PI ? 2 * Math.PI - d : d;
  };
  const corners: number[] = [];
  for (let i = win; i < p.length - win; i++) {
    const t = turn(i);
    if (t < 0.75) continue;
    let top = true;
    for (let k = -win; k <= win; k++) if (turn(clamp(i + k, 0, p.length - 1)) > t + (k > 0 ? 0 : 1e-6)) top = false;
    if (top && (!corners.length || i - corners[corners.length - 1]! > win)) corners.push(i);
  }

  let end: End = ENDS[raw.type[0] ?? ''] ?? (o.kana ? 'tome' : 'tome');
  if (o.kana) end = kanaEnd(p, corners, L, s);
  if (o.needle) end = 'harai';
  // Long "dots" (the right leg of 六, 貝) are written like short pressed strokes.
  const longDot = end === 'dot' && L > 0.24;

  // A thick brush swallows short hooks. Stretch the flick so it survives.
  if (end === 'hane') {
    const c = corners.length ? corners[corners.length - 1]! : p.length - Math.round(0.07 / STEP);
    const from = Math.max(c, p.length - 1 - Math.round(0.2 / STEP));
    const cx = p[from]![0]!, cy = p[from]![1]!;
    const hook = s[p.length - 1]! - s[from]!;
    const k = clamp(0.115 / Math.max(hook, 0.02), 1, 1.7);
    for (let i = from; i < p.length; i++) p[i] = [cx + (p[i]![0]! - cx) * k, cy + (p[i]![1]! - cy) * k];
    p = [...p.slice(0, from), ...resample(p.slice(from), STEP)];
    s = arclen(p);
    L = s[s.length - 1]!;
  }

  // 捺: after the heel the brush is dragged out nearly level, whatever the skeleton says.
  if (end === 'foot') {
    const from = Math.round((p.length - 1) * 0.76);
    for (let i = from + 1; i < p.length; i++) {
      const a = raw.p[i - 1]!, b = raw.p[i]!;
      const h = Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!);
      const k = smooth(from, from + (p.length - from) * 0.5, i) * 0.72;
      const d = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) * 1.08;
      const q = lerp(h, 0.02, k);
      p[i] = [p[i - 1]![0]! + Math.cos(q) * d, p[i - 1]![1]! + Math.sin(q) * d];
    }
    s = arclen(p);
    L = s[s.length - 1]!;
  }

  // 起筆: the tip lands from the upper left at 45 degrees, then the brush turns into the stroke.
  const h0 = Math.atan2(p[Math.min(win * 2, p.length - 1)]![1]! - p[0]![1]!, p[Math.min(win * 2, p.length - 1)]![0]! - p[0]![0]!);
  const rising = h0 < -0.35 && h0 > -1.4;
  let lead = 0;
  if (end !== 'dot' && !rising && L > 0.1) {
    const horiz = Math.abs(Math.sin(h0)) < 0.5;
    lead = o.kana ? 0.014 : horiz ? 0.034 : 0.026;
    const a = horiz ? 0.98 : 0.6; // steeper entry on horizontals
    p.unshift([p[0]![0]! - Math.cos(a) * lead, p[0]![1]! - Math.sin(a) * lead]);
    p = [...resample(p.slice(0, 2), STEP), ...p.slice(2)];
    s = arclen(p);
    L = s[s.length - 1]!;
  }

  // 収筆 of a horizontal: the brush sinks down to the right and folds back, leaving a slanted shoulder.
  let tail = 0;
  const he = Math.atan2(p[p.length - 1]![1]! - p[p.length - 14 < 0 ? 0 : p.length - 14]![1]!, p[p.length - 1]![0]! - p[p.length - 14 < 0 ? 0 : p.length - 14]![0]!);
  if (end === 'tome' && !o.kana && L > 0.1 && Math.abs(he) < 0.45) {
    tail = 0.026;
    const e = p[p.length - 1]!;
    p.push(...resample([e, [e[0]! + Math.cos(0.95) * tail, e[1]! + Math.sin(0.95) * tail]], STEP).slice(1));
    s = arclen(p);
    L = s[s.length - 1]!;
  }

  const cs = corners.map((c) => s[clamp(c + (lead ? Math.round(lead / STEP) : 0), 0, p.length - 1)]!).filter((c) => c > 0.05 && c < L - 0.03);
  const hookAt = end === 'hane' ? (cs.length && L - cs[cs.length - 1]! < 0.24 ? cs[cs.length - 1]! : L - 0.1) : L;

  // Direction-dependent body weight, smoothed: the brush is held at an angle, so horizontals
  // come out lean and verticals heavy.
  const body: number[] = p.map((_, i) => {
    const a = p[Math.max(0, i - 6)]!, b = p[Math.min(p.length - 1, i + 6)]!;
    const v = Math.abs(b[1]! - a[1]!) / Math.max(1e-6, Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!));
    return lerp(o.kana ? 0.62 : LEAN, 0.82, v ** 0.9);
  });
  for (let pass = 0; pass < 3; pass++) for (let i = 1; i < body.length - 1; i++) body[i] = (body[i - 1]! + body[i]! * 2 + body[i + 1]!) / 4;

  const marks = [0, ...cs, end === 'hane' ? hookAt : L];
  const n = p.length;
  const w: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const at = s[i]!;
    const t = at / L;
    let v = body[i]!;

    // Between two presses the brush lifts: the longer the run, the thinner its waist.
    let a = 0, b = L;
    for (const m of marks) { if (m <= at + 1e-6) a = m; else { b = m; break; } }
    const run = b - a;
    const mid = Math.sin(Math.PI * clamp((at - a) / Math.max(run, 1e-6), 0, 1));
    v *= 1 - mid * clamp(run * 0.17, 0.02, 0.13);

    if (end === 'dot' && !longDot) {
      // 点: the tip touches, the belly sinks in, the brush lifts back into itself.
      v = t < 0.66 ? lerp(0.16, 1.0, smooth(-0.16, 0.66, t) ** 1.1) : lerp(1.0, 0.74, smooth(0.66, 1.05, t));
      w[i] = v;
      continue;
    }
    if (end === 'foot' || longDot) {
      // 捺: slips in thin, leans harder and harder, stops, then drags out flat to a point.
      const heel = longDot ? 0.8 : 0.77;
      v = t < heel
        ? lerp(0.36, 1, 1 - (1 - (t / heel) ** 1.2) ** 1.25)
        : lerp(1, longDot ? 0.55 : 0, ((t - heel) / (1 - heel)) ** (longDot ? 1.8 : 1.12));
      w[i] = v;
      continue;
    }

    // 起筆 press.
    const startPress = rising ? 0.96 : lerp(0.79, 0.9, smooth(LEAN, 0.8, body[Math.min(n - 1, 16)]!));
    const past = at - lead * 0.8;
    v = Math.max(v, lerp(v, startPress, past < 0 ? 1 : bell(past, 0.09)));
    if (lead) v *= lerp(0.3, 1, smooth(-lead * 0.2, lead * 1.25, at));

    // 転折: shoulders. The brush stops, leans on its side, and turns.
    for (const c of cs) {
      if (end === 'hane' && c === hookAt) continue;
      const d = at - c;
      v = Math.max(v, lerp(v, 1.0, bell(d, d < 0 ? 0.034 : 0.055)));
      // the breath taken just before the turn
      v *= 1 - 0.1 * bell(d + 0.09, 0.045);
    }

    if (end === 'tome') {
      // 止め: lean back in and stop dead. Horizontals settle down to the right.
      const back = L - at - tail;
      v = Math.max(v, lerp(v, tail ? 0.86 : 0.9, back < 0 ? 1 : bell(back, tail ? 0.07 : 0.06)));
      if (back < 0) v *= lerp(1, 0.38, (-back / tail) ** 1.3);
      else if (!tail && L - at < 0.012) v *= lerp(0.86, 1, (L - at) / 0.012);
    } else if (end === 'hane') {
      // 跳ね: sink at the bottom of the stroke, gather, and flick off the paper.
      if (at <= hookAt) v = Math.max(v, lerp(v, 0.94, bell(hookAt - at, 0.06)));
      else {
        const u = (at - hookAt) / (L - hookAt);
        v = lerp(0.94, 0, u ** 0.7);
      }
    } else if (end === 'harai') {
      // 払い: keep the weight through the first half, then lift steadily while still moving.
      const from = cs.length ? cs[cs.length - 1]! : 0;
      const u = clamp((at - from) / (L - from), 0, 1);
      const long = clamp((L - from) * 2.2, 0, 1);
      const swell = o.needle ? 0 : 0.1 * bell(u - 0.36, 0.2) * long;
      const lift0 = o.needle ? 0.58 : rising ? 0.05 : lerp(0.18, 0.4, long);
      v = (v + swell) * (u < lift0 ? 1 : (1 - (u - lift0) / (1 - lift0)) ** (rising ? 0.95 : 0.82));
    }
    w[i] = v;
  }

  // Slightly uneven hand: slow pressure drift, different for every stroke.
  for (let i = 0; i < n; i++) {
    const at = s[i]!;
    w[i] = clamp(w[i]! * (1 + 0.035 * Math.sin(at * 17 + o.rand * 40) + 0.05 * (o.rand - 0.5)), 0, 1);
  }

  // The foot of 捺 drags along its lower edge, so that edge stays straight while the top closes in.
  if (end === 'foot') {
    const heel = 0.77;
    for (let i = 0; i < n; i++) {
      const t = s[i]! / L;
      p[i]![1]! += Math.max(0, 1.0 - w[i]!) * HW * 0.5 * smooth(heel - 0.08, heel + 0.1, t);
    }
  }

  return { p: p.map((q, i) => [q[0]!, q[1]!, w[i]!]), events: [0, lead, ...cs, hookAt, L - tail, L] };
}

/** Hiragana carry no stroke types in KanjiVG. Read the ending from the shape. */
function kanaEnd(p: number[][], corners: number[], L: number, s: number[]): End {
  const n = p.length;
  const last = corners.length ? L - s[corners[corners.length - 1]!]! : L;
  if (corners.length && last < 0.14) return 'hane';
  if (L < 0.2) return 'dot';
  const a = p[Math.max(0, n - 14)]!, b = p[n - 1]!;
  const h = Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!);
  // Leaving down-left or curling back: a sweep. Leaving right or straight down: a stop.
  return h > 1.75 || h < -0.4 ? 'harai' : 'tome';
}

/** Crowded characters are written with less brush, or they close up into a blot. */
function density(strokes: Pressed[]): number {
  if (strokes.length < 2) return 1;
  const gaps: number[] = [];
  const dir = (q: number[][], i: number) => {
    const a = q[Math.max(0, i - 3)]!, b = q[Math.min(q.length - 1, i + 3)]!;
    const l = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) || 1;
    return [(b[0]! - a[0]!) / l, (b[1]! - a[1]!) / l] as const;
  };
  for (let i = 0; i < strokes.length; i++) {
    const A = strokes[i]!.p;
    for (let k = 4; k < A.length - 4; k += 6) {
      const da = dir(A, k);
      let best = 1;
      for (let j = 0; j < strokes.length; j++) {
        if (j === i) continue;
        const B = strokes[j]!.p;
        for (let m = 0; m < B.length; m += 4) {
          const dx = B[m]![0]! - A[k]![0]!, dy = B[m]![1]! - A[k]![1]!;
          const d = Math.hypot(dx, dy);
          if (d > best || d < 1e-4) continue;
          const db = dir(B, m);
          if (Math.abs(da[0] * db[0] + da[1] * db[1]) < 0.85) continue; // crossing, not crowding
          if (Math.abs((dx * da[0] + dy * da[1]) / d) > 0.5) continue; // ahead, not beside
          best = d;
        }
      }
      if (best < 1) gaps.push(best);
    }
  }
  if (gaps.length < 4) return 1;
  gaps.sort((a, b) => a - b);
  const g = gaps[Math.floor(gaps.length * 0.22)]!;
  return clamp((g * 0.4) / HW, 0.44, 1);
}

/** Pick 12-40 points: dense where the pressure changes fast, sparse along calm runs. */
function sample({ p, events }: Pressed): number[] {
  const s = arclen(p);
  const L = s[s.length - 1]!;
  const out: number[] = [];
  let at = 0, j = 0;
  const cap = clamp(L / 10, 0.008, 0.032);
  for (;;) {
    while (j < p.length - 2 && s[j + 1]! < at) j++;
    const t = clamp((at - s[j]!) / Math.max(1e-9, s[j + 1]! - s[j]!), 0, 1);
    const a = p[j]!, b = p[j + 1]!;
    out.push(lerp(a[0]!, b[0]!, t), lerp(a[1]!, b[1]!, t), lerp(a[2]!, b[2]!, t));
    if (at >= L) break;
    let near = 1;
    for (const e of events) near = Math.min(near, Math.abs(e - at));
    at += lerp(Math.min(0.0095, cap), cap, smooth(0.01, 0.1, near));
    if (L - at < 0.004) at = L;
  }
  return out;
}

// ------------------------------------------------------------------ main

const rand = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

function build(ch: string, src: string): string {
  const raws: Raw[] = [];
  for (const m of src.matchAll(/<path\b[^>]*>/g)) {
    const d = /\sd="([^"]+)"/.exec(m[0]);
    if (d) raws.push({ type: /kvg:type="([^"]*)"/.exec(m[0])?.[1] ?? '', p: flatten(d[1]!) });
  }
  const code = ch.codePointAt(0)!;
  const kana = code >= 0x3040 && code <= 0x30ff;
  const pressed = raws.map((r, i) =>
    press(r, {
      isLast: i === raws.length - 1,
      kana,
      needle: i === raws.length - 1 && NEEDLE.has(ch) && r.type[0] === '㇑',
      rand: rand(code + i * 13),
    }));
  const k = density(pressed);
  for (const q of pressed) for (const v of q.p) v[2]! *= k;
  return pressed.map((q) => encode(sample(q))).join(' ');
}

const wanted = new Set<string>();
const add = (t: string) => { for (const c of t) if (/[\u3005\u3041-\u30ff\u3400-\u9fff]/.test(c)) wanted.add(c); };
for (const w of WEAPONS) add(w.kanji);
for (const s of SEALS) add(s.k);
for (const e of EMOTES) add(e);
add(KILLS + WORDS + HIRAGANA + process.argv.slice(2).join(''));
for (const t of Object.values(TEXT)) add(t.kanji + t.jp.join(''));

await mkdir(CACHE, { recursive: true });
const chars = [...wanted].sort();
const missing: string[] = [];
const rows: string[] = new Array(chars.length);
let next = 0;
await Promise.all(Array.from({ length: 12 }, async () => {
  while (next < chars.length) {
    const i = next++;
    const text = await svg(chars[i]!);
    if (!text) missing.push(chars[i]!);
    else rows[i] = `  ${chars[i]}: "${build(chars[i]!, text)}",`;
  }
}));

await writeFile(OUT, `// Generated by scripts/kanji-build.ts. Do not edit.
// Stroke data derived from KanjiVG, (C) Ulrich Apel, CC BY-SA 3.0. See docs/CREDITS.md.
export const DATA: Record<string, string> = {
${rows.filter(Boolean).join('\n')}
};
`);
const size = rows.join('').length;
console.log(`${chars.length - missing.length} characters, ${(size / 1024).toFixed(0)} KB${missing.length ? `, MISSING ${missing.join('')}` : ''}`);
