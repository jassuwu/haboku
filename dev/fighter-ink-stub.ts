/** Canvas-2D stand-in for the real renderer, good enough to judge poses by. */
import { PAPER_COLOR } from '../src/shared/identity.ts';
import { hash } from '../src/shared/rng.ts';
import type { BrushStroke, Burst, Camera, GlyphOpts, InkRenderer } from '../src/client/gfx/api.ts';

const css = (c: number, a: number) => `rgba(${c >> 16},${(c >> 8) & 255},${c & 255},${a})`;
const LAYERS = ['back', 'mid', 'front', 'top'] as const;

export function createStubInk(canvas: HTMLCanvasElement): InkRenderer {
  const g = canvas.getContext('2d')!;
  let cam: Camera = { x: 960, y: 540, zoom: 1, rot: 0 };
  let time = 0;
  const queue: Record<string, (() => void)[]> = { back: [], mid: [], front: [], top: [] };
  const dpr = devicePixelRatio;

  const paint = (s: BrushStroke) => {
    const n = s.n ?? s.pts.length / 4;
    const p = Array.from({ length: n * 4 }, (_, i) => s.pts[i]!);
    const st = { ...s };
    return () => {
      const step = Math.floor(time * 10);
      const boil = (st.boil ?? 0.35) * 0.9;
      g.globalCompositeOperation = st.opaque ? 'source-over' : 'multiply';
      const nx: number[] = [];
      const ny: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1) * 4;
        const b = Math.min(n - 1, i + 1) * 4;
        const dx = p[b]! - p[a]!;
        const dy = p[b + 1]! - p[a + 1]!;
        const l = Math.hypot(dx, dy) || 1;
        nx.push(-dy / l);
        ny.push(dx / l);
      }
      let wmax = 0;
      let load = 0;
      for (let i = 0; i < n; i++) {
        wmax = Math.max(wmax, p[i * 4 + 2]!);
        load += p[i * 4 + 3]! / n;
        p[i * 4] = p[i * 4]! + (hash(i + st.seed * 31, step) - 0.5) * boil;
        p[i * 4 + 1] = p[i * 4 + 1]! + (hash(i + st.seed * 17, step + 9) - 0.5) * boil;
      }
      const alpha = st.alpha ?? 1;
      if (load > 0.55) {
        g.fillStyle = css(st.color, alpha * (load - 0.4) / 0.6);
        g.beginPath();
        for (let i = 0; i < n; i++) g.lineTo(p[i * 4]! + nx[i]! * p[i * 4 + 2]!, p[i * 4 + 1]! + ny[i]! * p[i * 4 + 2]!);
        for (let i = n - 1; i >= 0; i--) g.lineTo(p[i * 4]! - nx[i]! * p[i * 4 + 2]!, p[i * 4 + 1]! - ny[i]! * p[i * 4 + 2]!);
        g.fill();
        g.beginPath();
        g.arc(p[0]!, p[1]!, p[2]!, 0, 7);
        g.fill();
        g.beginPath();
        g.arc(p[n * 4 - 4]!, p[n * 4 - 3]!, p[n * 4 - 2]!, 0, 7);
        g.fill();
      }
      const B = Math.max(4, Math.min(26, Math.round(wmax * 1.6)));
      for (let b = 0; b < B; b++) {
        const o = ((b + 0.5) / B) * 2 - 1;
        const h = hash(b + 1, st.seed * 77);
        const lw = (2 / B) * 1.15;
        const start = Math.floor(h * (st.fray ?? 0.3) * n * 0.25);
        const end = n - Math.floor(hash(b + 5, st.seed) * (st.frayTail ?? st.fray ?? 0.3) * n * 0.35);
        for (let i = start; i < end - 1; i++) {
          const l = p[i * 4 + 3]!;
          const gap = hash(b * 13 + Math.floor(i / 3), st.seed * 7) * 0.6 + h * 0.5;
          if (gap > 0.15 + l * 1.05) continue;
          g.strokeStyle = css(st.color, alpha * (0.45 + 0.5 * l));
          g.lineWidth = Math.max(0.3, lw * p[i * 4 + 2]!);
          g.beginPath();
          g.moveTo(p[i * 4]! + nx[i]! * p[i * 4 + 2]! * o, p[i * 4 + 1]! + ny[i]! * p[i * 4 + 2]! * o);
          g.lineTo(p[i * 4 + 4]! + nx[i + 1]! * p[i * 4 + 6]! * o, p[i * 4 + 5]! + ny[i + 1]! * p[i * 4 + 6]! * o);
          g.stroke();
        }
      }
    };
  };

  const r: InkRenderer = {
    canvas,
    get width() {
      return canvas.clientWidth;
    },
    get height() {
      return canvas.clientHeight;
    },
    quality: 'high',
    resize() {
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
    },
    begin(c, t) {
      cam = c;
      time = t;
      for (const l of LAYERS) queue[l]!.length = 0;
    },
    end() {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = css(PAPER_COLOR, 1);
      g.fillRect(0, 0, canvas.width, canvas.height);
      const z = cam.zoom * dpr;
      g.setTransform(z, 0, 0, z, canvas.width / 2 - cam.x * z, canvas.height / 2 - cam.y * z);
      for (const l of LAYERS) for (const f of queue[l]!) f();
    },
    draw(s) {
      queue[s.layer ?? 'mid']!.push(paint(s));
    },
    dot(x, y, rad, color, o = {}) {
      queue[o.layer ?? 'mid']!.push(() => {
        g.globalCompositeOperation = o.opaque ? 'source-over' : 'multiply';
        g.fillStyle = css(color, (o.alpha ?? 1) * (0.35 + 0.65 * (o.load ?? 1)));
        g.beginPath();
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          const k = rad * (1 + 0.05 * Math.sin(a * 3 + (o.seed ?? 0)));
          g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
        }
        g.fill();
      });
    },
    glyph(ch: string, o: GlyphOpts) {
      queue[o.layer ?? 'mid']!.push(() => {
        g.save();
        g.translate(o.x, o.y);
        g.rotate(o.rot ?? 0);
        g.globalCompositeOperation = o.opaque ? 'source-over' : 'multiply';
        g.fillStyle = css(o.color, o.alpha ?? 1);
        g.font = `bold ${o.size}px serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(ch, 0, 0);
        g.restore();
      });
    },
    sea() {},
    bake() {},
    bakeGlyph() {},
    splat() {},
    wash() {},
    seal() {},
    burst(_b: Burst) {},
    impact() {},
    shake() {},
    newPaper() {},
    setTone() {},
    exportPainting: async () => new Blob(),
    toWorld: (px, py) => ({ x: cam.x + (px - r.width / 2) / cam.zoom, y: cam.y + (py - r.height / 2) / cam.zoom }),
    toScreen: (x, y) => ({ x: (x - cam.x) * cam.zoom + r.width / 2, y: (y - cam.y) * cam.zoom + r.height / 2 }),
    destroy() {},
  };
  r.resize();
  return r;
}
