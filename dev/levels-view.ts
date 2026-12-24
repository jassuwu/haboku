/** Contact sheet and motion view for the stages. */
import { LEVELS, type LevelDef } from '../src/shared/levels/index.ts';
import { applyPose, strokePose } from '../src/shared/levels/motion.ts';
import { Hz } from '../src/shared/levels/types.ts';
import { ARENA_H, ARENA_W, BODY_H, BODY_R, KILL, PAPER } from '../src/shared/constants.ts';
import { Mat } from '../src/shared/types.ts';

type Ink = (c: CanvasRenderingContext2D, p: ArrayLike<number>, sx: number, sy: number, sw: number, ox?: number, oy?: number) => void;

const COLOR: Record<number, string> = {
  [Mat.Solid]: '#17130f', [Mat.OneWay]: '#8a6a3c', [Mat.Ice]: '#5f93b5', [Mat.Bounce]: '#3f8f4f', [Mat.Deadly]: '#c8301c', [Mat.Crumble]: '#7c6f8f',
};
const pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };
const o = { x: 0, y: 0 };

function posed(l: LevelDef, i: number, t: number): number[] {
  const s = l.strokes[i]!;
  strokePose(s.motion, t, pose);
  const out: number[] = [];
  for (let k = 0; k < s.pts.length; k += 3) {
    applyPose(pose, s.pts[k]!, s.pts[k + 1]!, o);
    out.push(o.x, o.y, s.pts[k + 2]!);
  }
  return out;
}

function body(c: CanvasRenderingContext2D, x: number, feet: number, color: string): void {
  c.strokeStyle = color;
  c.lineWidth = 3;
  c.beginPath();
  c.roundRect(x - BODY_R, feet - BODY_H, BODY_R * 2, BODY_H, BODY_R);
  c.stroke();
}

function draw(c: CanvasRenderingContext2D, l: LevelDef, t: number, plain: boolean, ink: Ink): void {
  c.fillStyle = '#f0e6d2';
  c.fillRect(PAPER.x, PAPER.y, PAPER.w, PAPER.h);
  if (!plain) {
    c.strokeStyle = '#0002';
    c.lineWidth = 2;
    c.strokeRect(0, 0, ARENA_W, ARENA_H);
    c.fillStyle = '#c8301c22';
    for (const [a, b] of l.drops) c.fillRect(a, -40, b - a, 30);
  }
  for (const h of l.hazards) {
    if (h.type !== Hz.Sea && h.type !== Hz.Flood) continue;
    c.fillStyle = '#1d1b1bcc';
    const y = h.type === Hz.Sea ? h.params.y! : h.params.low!;
    c.fillRect(PAPER.x, y, PAPER.w, 1300 - y);
    if (h.type === Hz.Flood && !plain) c.fillRect(PAPER.x, h.params.high!, PAPER.w, 3);
  }
  for (let i = 0; i < l.strokes.length; i++) {
    const s = l.strokes[i]!;
    c.fillStyle = plain && s.mat !== Mat.Deadly ? '#17130f' : COLOR[s.mat]!;
    const p = posed(l, i, t);
    ink(c, p, 1, 1, 1);
    if (plain) continue;
    c.fillStyle = '#fff9';
    for (let k = 0; k < p.length; k += 3) c.fillRect(p[k]! - 2, p[k + 1]! - 2, 4, 4);
    if (s.motion) {
      c.save();
      c.globalAlpha = 0.12;
      c.fillStyle = COLOR[s.mat]!;
      for (let g = 1; g < 6; g++) ink(c, posed(l, i, t + (Math.abs(s.motion.period) * g) / 6), 1, 1, 1);
      c.restore();
    }
  }
  if (plain) return;
  l.spawns.forEach(([x, y], i) => {
    body(c, x, y, i < 6 ? '#1f5fae' : '#1f5fae66');
    c.fillStyle = '#1f5fae';
    c.font = '26px monospace';
    c.fillText(String(i), x - 8, y - BODY_H - 8);
  });
  // Jump arcs from the first two spawns: hold jump, hold a direction.
  c.setLineDash([10, 10]);
  c.lineWidth = 2;
  for (const [x, y] of l.spawns.slice(0, 2)) for (const d of [-1, 1]) {
    c.strokeStyle = '#2f9e6b';
    c.beginPath();
    for (let k = 0; k < 75; k++) {
      const q = k / 60;
      c.lineTo(x + d * 560 * q, y - 1000 * q + 0.5 * 2700 * l.gravity * q * q);
    }
    c.stroke();
  }
  c.setLineDash([]);
  c.strokeStyle = '#c8301c88';
  c.beginPath();
  c.moveTo(PAPER.x, KILL.bottom);
  c.lineTo(2400, KILL.bottom);
  c.stroke();
}

export function levels(view: string, q: URLSearchParams, grid: HTMLElement, ink: Ink): void {
  const ids = q.get('id')?.split(',');
  const list = LEVELS.filter((l) => !ids || ids.includes(l.id));
  const cols = Number(q.get('cols') ?? (ids ? Math.min(2, ids.length) : 4));
  grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  const plain = q.has('plain');
  const w = Math.min(1600, (innerWidth / cols) * 2);
  const cells = list.map((l) => {
    const fig = document.createElement('figure');
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = (w * PAPER.h) / PAPER.w;
    const cap = document.createElement('figcaption');
    cap.textContent = `${l.kanji} ${l.id} · ${l.meaning} · ${l.pool} · ${l.chunkCount} chunks${l.gravity !== 1 ? ` · g ${l.gravity}` : ''}${l.hazards.length ? ` · hz ${l.hazards.map((h) => h.type).join()}` : ''}`;
    fig.append(cv, cap);
    grid.append(fig);
    const c = cv.getContext('2d')!;
    c.scale(w / PAPER.w, w / PAPER.w);
    c.translate(-PAPER.x, -PAPER.y);
    return { c, l };
  });
  const t0 = Number(q.get('t') ?? 0);
  if (view !== 'anim') for (const { c, l } of cells) draw(c, l, t0, plain, ink);
  else {
    const start = performance.now();
    const tick = (): void => {
      const t = t0 + ((performance.now() - start) / 1000) * 60;
      for (const { c, l } of cells) draw(c, l, t, true, ink);
      requestAnimationFrame(tick);
    };
    tick();
  }
}
