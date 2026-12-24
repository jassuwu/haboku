/**
 * Ink playground: /dev/ink.html?scene=strokes
 *   t=1.5     run the scene deterministically (60 steps/s) up to that time, then freeze
 *   q=low     quality, x/y/z/r camera, shot=1 hides the overlay
 * window.__scene = { name, seek(t), ready, stats(), ink }
 */
import { createInk } from '../src/client/gfx/index.ts';
import type { BrushStroke, Camera, InkRenderer } from '../src/client/gfx/api.ts';
import { PIGMENTS, SUMI, VERMILION } from '../src/shared/identity.ts';
import { hash, makeRng } from '../src/shared/rng.ts';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const ink = createInk(canvas);
ink.quality = q.get('q') === 'low' ? 'low' : 'high';

interface Scene { enter?(r: InkRenderer): void; at?: [number, (r: InkRenderer) => void][]; draw?(r: InkRenderer, t: number): void; cam?: Partial<Camera> }

/** x,y,w,load from a parametric curve. */
function curve(n: number, f: (t: number) => [number, number, number, number]): Float32Array {
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set(f(i / (n - 1)), i * 4);
  return a;
}
const line = (x0: number, y0: number, x1: number, y1: number, w: number, l0 = 1, l1 = l0, n = 8) =>
  curve(n, (t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, w, l0 + (l1 - l0) * t]);

/** A stand-in fighter, close to what the real one will draw. */
function figure(r: InkRenderer, x: number, y: number, t: number, slot: number, load = 1, seed = slot * 40): void {
  const p = PIGMENTS[slot], c = p.deep, s = Math.sin(t * 6 + slot), k = Math.cos(t * 6 + slot);
  const limb = (pts: number[], i: number, fray = 0.15) => r.draw({ pts, color: c, seed: seed + i, fray });
  limb([x, y - 18, 8, load, x + 3 + s * 2, y + 2, 7, load, x, y + 16, 6.5, load], 1);
  limb([x, y + 14, 6, load, x + 12 + s * 10, y + 30, 5.4, load, x + 8 + s * 20, y + 46, 5, load * 0.8], 2, 0.3);
  limb([x, y + 14, 6, load, x - 6 - s * 10, y + 32, 5.4, load, x - 14 - s * 18, y + 46, 5, load * 0.8], 3, 0.3);
  limb([x, y - 14, 5, load, x + 16, y - 6 + k * 6, 4.4, load, x + 32, y - 14 + k * 8, 4, load], 4);
  limb([x, y - 14, 5, load, x - 12, y - 2 - k * 6, 4.4, load, x - 20, y + 10 - k * 8, 4, load], 5);
  r.dot(x + 2, y - 34, 12, c, { seed: seed + 6, load: Math.max(0.5, load) });
  r.draw({ pts: curve(12, (u) => [x - u * 78 + 4, y - 23 + Math.sin(t * 7 - u * 5 + slot) * 12 * u + u * 6, 5.5 - 2.5 * u, 1 - 0.4 * u]), color: p.hex, seed: seed + 7, opaque: true, fray: 0.6 });
}

const scenes: Record<string, Scene> = {
  strokes: {
    draw(r) {
      const rows = 6;
      for (let i = 0; i < rows; i++) {
        const load = 1 - i / (rows - 1);
        r.draw({ pts: curve(24, (t) => [80 + t * 620, 110 + i * 105 + Math.sin(t * 5 + i) * 16, 22 + 12 * Math.sin(t * 3.1), load]), color: SUMI, seed: i + 1, fray: 0.3 });
        r.draw({ pts: curve(16, (t) => [760 + t * 300, 110 + i * 105 + Math.sin(t * 4 + i) * 20, 7 - 3 * t, load]), color: SUMI, seed: i + 20, fray: i / 5 });
      }
      // speed: load drops along the stroke
      r.draw({ pts: curve(30, (t) => [80 + t * 980, 760 + Math.sin(t * 2.4) * -40, 46 - 20 * t, 1.05 - 1.05 * t]), color: SUMI, seed: 60, fray: 1 });
      r.draw({ pts: curve(30, (t) => [80 + t * 980, 900 - Math.sin(t * 3) * 20, 60, 0.75 - 0.6 * t]), color: SUMI, seed: 61, fray: 0.8 });
      // corners, loops, self overlap
      r.draw({ pts: [1160, 120, 14, 1, 1400, 120, 14, 1, 1200, 230, 14, 1, 1420, 240, 14, 0.7], color: SUMI, seed: 70 });
      r.draw({ pts: curve(40, (t) => [1290 + Math.cos(t * 9) * (30 + t * 90), 400 + Math.sin(t * 9) * (30 + t * 70), 12, 1 - 0.5 * t]), color: SUMI, seed: 71 });
      r.draw({ pts: curve(40, (t) => [1160 + t * 260, 580 + Math.sin(t * 40) * 40, 7, 1]), color: SUMI, seed: 72, alpha: 0.5 });
      r.draw({ pts: [1190, 700, 9, 1, 1192, 703, 9, 1], color: SUMI, seed: 73 });
      r.draw({ pts: [1250, 700, 12, 1], color: SUMI, seed: 74 });
      r.draw({ pts: [1310, 690, 3, 1, 1330, 712, 9, 1, 1336, 720, 6, 1], color: SUMI, seed: 75 });
      PIGMENTS.forEach((p, i) => {
        r.draw({ pts: curve(14, (t) => [1500 + t * 330, 120 + i * 70 + Math.sin(t * 5) * 10, 17, 1 - 0.8 * t]), color: p.hex, seed: 80 + i, fray: 0.6 });
        r.draw({ pts: curve(14, (t) => [1500 + t * 330, 150 + i * 70 + Math.sin(t * 5) * 10, 8, 1 - 0.8 * t]), color: p.deep, seed: 90 + i, fray: 0.6 });
      });
      // mixing: indigo over kerria gold, both ways
      r.draw({ pts: line(1500, 640, 1840, 640, 26), color: PIGMENTS[3].hex, seed: 100 });
      r.draw({ pts: line(1600, 580, 1620, 720, 22), color: PIGMENTS[1].hex, seed: 101 });
      r.draw({ pts: line(1720, 580, 1740, 720, 22), color: PIGMENTS[0].hex, seed: 102, opaque: true });
      r.draw({ pts: line(1440, 800, 1860, 800, 40), color: SUMI, seed: 103 });
      r.draw({ pts: line(1470, 790, 1830, 806, 9, 1, 0.3), color: 0xfffaf0, seed: 104, opaque: true, fray: 0.8 });
      for (let i = 0; i < 6; i++) r.dot(1460 + i * 76, 920, 28 - i * 4, i === 2 ? VERMILION : SUMI, { seed: i + 3, load: 1 - i * 0.14 });
    },
  },
  splats: {
    enter(r) {
      r.splat({ x: 330, y: 300, r: 90, color: SUMI, seed: 5 });
      r.splat({ x: 860, y: 280, r: 60, color: PIGMENTS[0].deep, dx: 1, dy: -0.2, spread: 0.7, seed: 9 });
      r.splat({ x: 1420, y: 260, r: 70, color: PIGMENTS[1].deep, dx: 1, dy: 0.4, spread: 0.4, wet: 1, seed: 12 });
      r.splat({ x: 300, y: 760, r: 40, color: PIGMENTS[2].deep, dx: 1, dy: 0, spread: 1, seed: 14 });
      r.splat({ x: 900, y: 720, r: 80, color: PIGMENTS[3].hex, seed: 21, wet: 0.8 });
      r.splat({ x: 1540, y: 760, r: 50, color: PIGMENTS[4].deep, dx: -0.6, dy: -1, spread: 0.6, seed: 23 });
      for (let i = 0; i < 9; i++) r.splat({ x: 1180 + i * 34, y: 980 - (i % 3) * 30, r: 3 + i * 2, color: SUMI, dx: 1, dy: -0.3, seed: 31 + i });
    },
    at: [[0.5, (r) => r.splat({ x: 985, y: 760, r: 70, color: PIGMENTS[1].hex, dx: 1, dy: 0.1, seed: 22, wet: 0.8 })],
      [0.2, (r) => r.burst({ x: 640, y: 560, color: PIGMENTS[0].deep, count: 90, dx: 1, dy: -0.5, speed: 900, cone: 0.7, size: [1, 9], gravity: 1600, life: 0.8 })]],
  },
  burst: {
    draw(r, t) { figure(r, 960, 620, t, 1); },
    at: [[0.1, (r) => r.burst({ x: 960, y: 590, color: PIGMENTS[1].deep, count: 160, dx: 1, dy: -0.7, speed: 1100, cone: 0.8, size: [1, 11], gravity: 1500, life: 0.9 })],
      [0.1, (r) => r.burst({ x: 500, y: 590, color: SUMI, count: 120, dx: 0, dy: 0, speed: 700, cone: 3.2, size: [1, 8], gravity: 900, life: 0.6 })]],
  },
  bake: {
    enter(r) {
      for (let i = 0; i < 5; i++) r.bake({ pts: curve(24, (t) => [120 + t * 760, 140 + i * 150 + Math.sin(t * 4 + i) * 30, 26, 1 - 0.7 * t]), color: SUMI, seed: 5 + i, fray: 0.7 }, i / 4);
      for (let i = 0; i < 6; i++) r.bake({ pts: line(1000, 160 + i * 60, 1700, 190 + i * 60, 24), color: PIGMENTS[i].hex, seed: 40 + i, alpha: 0.8 }, 0.6);
      for (let i = 0; i < 6; i++) r.bake({ pts: line(1060 + i * 110, 120, 1080 + i * 110, 560, 22), color: PIGMENTS[i].hex, seed: 50 + i, alpha: 0.8 }, 0.6);
      r.bakeGlyph('山', { x: 1350, y: 800, size: 380, color: SUMI, weight: 0.06, seed: 3 }, 0.7);
    },
  },
  kanji: {
    draw(r, t) {
      const p = Math.min(1, t / 1.4), chars = [...(q.get('k') ?? '斬爆落龍山月刀風雷始')];
      chars.forEach((c, i) => r.glyph(c, { x: 250 + (i % 5) * 355, y: 300 + Math.floor(i / 5) * 470, size: 330, color: SUMI, progress: p, seed: i + 1, dry: 0.12 + 0.1 * (i % 5), weight: 0.05 + 0.006 * (i % 3) }));
    },
  },
  giant: {
    draw(r, t) {
      const p = Math.min(1, t / 1.6);
      r.glyph(q.get('k') ?? '山', { x: 960, y: 540, size: 1000, color: SUMI, progress: p, seed: 4, dry: num('dry', 0.3), weight: 0.045 });
      if (p >= 1) for (let i = 0; i < 4; i++) figure(r, 420 + i * 330, 780, t, i, 1 - i * 0.25);
    },
  },
  washes: {
    enter(r) {
      const ridge = (y: number, amp: number, seed: number, w: number) => {
        const a: number[] = [];
        for (let x = -300; x <= 2220; x += 40) a.push(x, y - amp * (hash(Math.floor((x + 9000) / 280), seed) * (1 - ((x + 9000) % 280) / 280) + hash(Math.floor((x + 9000) / 280) + 1, seed) * (((x + 9000) % 280) / 280)) - 20 * hash(x, seed), w);
        return a;
      };
      const mountain = (y: number, amp: number, seed: number) => { const a = ridge(y, amp, seed, 0); a.push(2220, 1000, 0, -300, 1000, 0, a[0], a[1], 0); return a; };
      r.wash({ pts: mountain(420, 300, 3), color: 0x5b5f63, ink: 0.35, soft: 0.25, seed: 3 });
      r.wash({ pts: mountain(640, 330, 8), color: 0x3a3c3f, ink: 0.5, soft: 0.12, seed: 8 });
      r.wash({ pts: ridge(900, 60, 5, 60), color: 0x5b5f63, ink: 0.4, soft: 1, seed: 11 });
      r.wash({ pts: [1500, 220, 90], color: VERMILION, ink: 0.55, soft: 0.05, seed: 12 });
      r.wash({ pts: [420, 260, 120], color: SUMI, ink: 0.4, soft: 0.9, seed: 13 });
      r.wash({ pts: [800, 220, 60, 1000, 200, 80, 1200, 240, 40], color: SUMI, ink: 0.3, soft: 0.5, seed: 14 });
    },
    draw(r, t) { figure(r, 960, 830, t, 0); },
  },
  seal: {
    enter(r) {
      r.seal('山', 330, 320, 260, { rot: -0.04 });
      r.seal('破墨', 760, 320, 260, { rot: 0.03 });
      r.seal('龍虎月風', 1250, 330, 300, { rot: 0.02 });
      r.seal('山', 1650, 300, 110, { rot: 0.06 });
      r.seal('龍', 1650, 480, 70, {});
      r.bakeGlyph('山', { x: 700, y: 800, size: 360, color: SUMI, seed: 3 }, 0.5);
      r.seal('山', 860, 930, 90, { rot: 0.05 });
      r.seal('鬼', 1150, 860, 140, { color: PIGMENTS[1].hex });
    },
  },
  impact: {
    enter(r) {
      r.splat({ x: 1150, y: 640, r: 70, color: PIGMENTS[1].deep, dx: 1, dy: -0.4, spread: 0.7, seed: 9 });
      r.splat({ x: 500, y: 800, r: 40, color: SUMI, dx: -1, dy: -0.2, seed: 19 });
    },
    at: [[0.1, (r) => { r.impact({ kind: (q.get('kind') ?? 'invert') as 'invert', dur: 0.4, x: 1000, y: 600, lines: 1 }); r.burst({ x: 1030, y: 600, color: PIGMENTS[1].deep, count: 80, dx: 1, dy: -0.4, speed: 1300, cone: 0.6, size: [1, 9] }); }]],
    draw(r, t) {
      r.draw({ pts: line(200, 700, 1740, 690, 26, 1, 0.8, 30), color: SUMI, seed: 2 });
      figure(r, 860, 630, t, 0);
      figure(r, 1060, 600, t, 1, 0.5);
      r.draw({ pts: curve(16, (u) => [760 + 420 * u, 520 + 150 * Math.sin(u * 2.6), 2 + 14 * Math.sin(u * 3.1), 1 - 0.5 * u]), color: SUMI, seed: 30, fray: 0.9 });
      if (t > 0.1) r.glyph('斬', { x: 1480, y: 330, size: 380, color: SUMI, seed: 5, dry: 0.3 });
    },
  },
  sea: {
    draw(r, t) {
      r.draw({ pts: line(260, 640, 900, 650, 30, 1, 0.7, 20), color: SUMI, seed: 2 });
      figure(r, 700, 590, t, 2);
      figure(r, 1200, 840, t, 3);
      r.sea((x) => 830 + Math.sin(x * 0.008 + t * 1.4) * 16 + Math.sin(x * 0.021 - t * 2) * 7, SUMI, 0.9);
    },
  },
  fight: {
    enter(r) {
      r.wash({ pts: [300, 480, 120, 700, 420, 160, 1100, 470, 120, 1600, 420, 150], color: 0x6a6c70, ink: 0.35, soft: 1, seed: 4 });
      for (let i = 0; i < 7; i++) r.splat({ x: 300 + i * 220, y: 500 + 260 * hash(i, 3), r: 18 + 40 * hash(i, 4), color: PIGMENTS[i % 6].deep, dx: hash(i, 5) - 0.5, dy: hash(i, 6) - 0.7, seed: i + 100 });
    },
    draw(r, t) {
      r.glyph('山', { x: 960, y: 560, size: 960, color: SUMI, seed: 4, dry: 0.25, weight: 0.04, layer: 'back' });
      for (let i = 0; i < 6; i++) figure(r, 330 + i * 250, 640 + 90 * Math.sin(t * 2 + i * 1.3), t, i, 1 - i * 0.17);
    },
  },
  stress: {
    draw(r, t) {
      const n = num('n', 320);
      for (let i = 0; i < n; i++) {
        const a = hash(i, 1) * 6.28 + t * (hash(i, 2) - 0.5), x = 100 + hash(i, 3) * 1720, y = 80 + hash(i, 4) * 920, l = 60 + hash(i, 5) * 260;
        const big = hash(i, 8) < 0.1;
        STR.pts = curve2(20, x, y, a, l, big ? 28 : 5 + 6 * hash(i, 6), hash(i, 7));
        STR.color = i % 3 ? SUMI : PIGMENTS[i % 6].hex; STR.seed = i; STR.opaque = i % 9 === 0;
        r.draw(STR);
      }
      if (q.get('wet') !== '0' && Math.floor(t * 60) % 12 === 0) {
        const k = Math.floor(t * 5);
        r.splat({ x: hash(k, 1) * 1920, y: hash(k, 2) * 1080, r: 20 + 40 * hash(k, 3), color: PIGMENTS[k % 6].deep, dx: hash(k, 4) - 0.5, dy: hash(k, 5) - 0.5, seed: k });
        r.burst({ x: hash(k, 1) * 1920, y: hash(k, 2) * 1080, color: PIGMENTS[k % 6].deep, count: 40, dx: 0, dy: -1, speed: 800, cone: 1, size: [1, 7] });
      }
    },
  },
  paper: { cam: {} },
  image: {
    enter(r) {
      const c = document.createElement('canvas');
      c.width = 900; c.height = 300;
      const g = c.getContext('2d')!;
      g.font = '120px "Hiragino Mincho ProN", serif';
      g.fillText('ふるいけや', 20, 130);
      g.font = '60px "Hiragino Mincho ProN", serif';
      g.fillText('かわずとびこむ 水の音', 20, 240);
      r.bakeImage!(c, 500, 300, 900, 300, SUMI);
      r.bakeImage!(c, 500, 700, 300, 100, VERMILION);
      g.clearRect(0, 0, 900, 300);
    },
  },
  pull: {
    enter(r) { scenes.splats.enter!(r); r.bakeGlyph('山', { x: 960, y: 540, size: 800, color: SUMI, seed: 3 }); },
    at: [[0.5, (r) => { r.newPaper('pull'); r.wash({ pts: [960, 400, 200], color: SUMI, ink: 0.3, soft: 0.9, seed: 1 }); }]],
    draw(r, t) { if (t > 0.5) figure(r, 960, 620, t, 1); },
  },
  tone: { enter(r) { r.setTone({ dark: num('dark', 0.7), warm: num('warm', 0) }); scenes.splats.enter!(r); }, draw(r, t) { scenes.fight.draw!(r, t); } },
};
const STR: BrushStroke = { pts: [], color: 0, seed: 0 };
const C2 = new Float32Array(80);
function curve2(n: number, x: number, y: number, a: number, l: number, w: number, load: number): Float32Array {
  const c = Math.cos(a), s = Math.sin(a);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1) - 0.5, b = Math.sin(t * 6) * l * 0.15;
    C2[i * 4] = x + c * t * l - s * b; C2[i * 4 + 1] = y + s * t * l + c * b; C2[i * 4 + 2] = w * (0.6 + 0.4 * Math.sin((t + 0.5) * 3.1)); C2[i * 4 + 3] = load + 0.3 - t * 0.5;
  }
  return C2;
}

const name = q.get('scene') ?? 'strokes', scene = scenes[name] ?? scenes.strokes;
const cam: Camera = { x: num('x', 960), y: num('y', 540), zoom: 1, rot: num('r', 0) };
let t = 0, fired = 0, entered = false;
const events = (scene.at ?? []).slice().sort((a, b) => a[0] - b[0]);

function frame(dt: number): void {
  if (!entered) { entered = true; scene.enter?.(ink); }
  t += dt;
  while (fired < events.length && events[fired][0] <= t) events[fired++][1](ink);
  cam.zoom = num('z', Math.min(ink.width / 1920, ink.height / 1080));
  ink.begin(cam, t, dt);
  scene.draw?.(ink, t);
  ink.end();
}
/** Deterministic: always 60 steps per second from zero. */
function seek(to: number): void {
  if (to < t) { ink.newPaper('cut'); t = 0; fired = 0; entered = false; }
  while (t < to - 1e-6) frame(Math.min(1 / 60, to - t));
}

const hud = document.getElementById('hud')!, nav = document.getElementById('nav')!;
nav.innerHTML = Object.keys(scenes).concat('export').map((s) => `<a href="?scene=${s}">${s}</a>`).join('');
if (q.has('shot') || q.has('t')) document.body.classList.add('shot');

let acc = 0, frames = 0, cpu = 0, last = performance.now(), fps = 0, cpuMs = 0;
function loop(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const a = performance.now();
  frame(dt);
  cpu += performance.now() - a; acc += dt; frames++;
  if (acc > 0.5) {
    fps = frames / acc; cpuMs = cpu / frames;
    hud.textContent = `${name} ${ink.quality} ${canvas.width}x${canvas.height}  ${fps.toFixed(0)} fps  cpu ${cpuMs.toFixed(2)} ms`;
    acc = frames = cpu = 0;
  }
  requestAnimationFrame(loop);
}

async function start(): Promise<void> {
  if (name === 'export') {
    Object.assign(scene, scenes.fight);
    seek(3);
    const blob = await ink.exportPainting({ width: num('w', 3840), extra: (r) => { scenes.fight.draw!(r, 3); } });
    const im = new Image();
    im.src = URL.createObjectURL(blob);
    await im.decode();
    im.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;background:#1b1917';
    document.body.append(im);
    Object.assign(window, { __blob: blob });
  } else if (q.has('t')) seek(num('t', 1));
  else requestAnimationFrame(loop);
}
const makeAny = makeRng;
Object.assign(window, { __scene: { name, seek, ink, ready: start(), stats: () => ({ fps, cpuMs }), frame, makeAny } });
