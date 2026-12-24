/**
 * LEVELS dev page, plain canvas 2D.
 *   ?view=kanji&c=永字八法&s=400   brush data
 *   ?view=sheet[&plain=1][&id=yama][&cols=3][&t=0]   every stage, annotated or as pure ink
 *   ?view=anim[&id=kawa]   motion
 */
import { glyph, GLYPHS } from '../src/shared/kanji/index.ts';

const q = new URLSearchParams(location.search);
const grid = document.getElementById('grid')!;
const view = q.get('view') ?? 'sheet';

export function ink(c: CanvasRenderingContext2D, p: ArrayLike<number>, sx: number, sy: number, sw: number, ox = 0, oy = 0): void {
  c.beginPath();
  for (let i = 0; i < p.length; i += 3) {
    const x = ox + p[i]! * sx, y = oy + p[i + 1]! * sy, r = Math.max(0.3, p[i + 2]! * sw);
    c.moveTo(x + r, y);
    c.arc(x, y, r, 0, 7);
    if (i + 3 >= p.length) break;
    const x2 = ox + p[i + 3]! * sx, y2 = oy + p[i + 4]! * sy, r2 = Math.max(0.3, p[i + 5]! * sw);
    const d = Math.hypot(x2 - x, y2 - y) || 1;
    const nx = -(y2 - y) / d, ny = (x2 - x) / d;
    c.moveTo(x - nx * r, y - ny * r);
    c.lineTo(x2 - nx * r2, y2 - ny * r2);
    c.lineTo(x2 + nx * r2, y2 + ny * r2);
    c.lineTo(x + nx * r, y + ny * r);
    c.closePath();
  }
  c.fill('nonzero');
}

function kanji(): void {
  const s = Number(q.get('s') ?? 150);
  const list = q.get('c') ? [...q.get('c')!] : GLYPHS;
  grid.style.gridTemplateColumns = `repeat(auto-fill, ${s}px)`;
  for (const ch of list) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = s * 2;
    const c = cv.getContext('2d')!;
    c.scale(2, 2);
    c.fillStyle = '#17130f';
    const g = glyph(ch);
    if (g) for (const k of g.strokes) ink(c, k, s, s, s * 0.055);
    if (q.get('pts') && g) {
      c.fillStyle = '#c8301c';
      for (const k of g.strokes) for (let i = 0; i < k.length; i += 3) c.fillRect(k[i]! * s - 1, k[i + 1]! * s - 1, 2, 2);
    }
    grid.append(cv);
  }
}

if (view === 'kanji') kanji();
else void import('./levels-view.ts').then((m) => m.levels(view, q, grid, ink));
document.title = 'ready';
