/** One camera: keeps the living in frame, never shows more desk than it must, leans into kills. */
import { ARENA_H, ARENA_W, PAPER } from '../../shared/constants.ts';
import { LEVELS } from '../../shared/levels/index.ts';
import { Phase, type World } from '../../shared/types.ts';
import type { Camera } from '../gfx/api.ts';

export interface Insets {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface CameraRig {
  readonly cam: Camera;
  /** `inset` = CSS pixels at each edge covered by paper of the UI's own. */
  update(w: World, vw: number, vh: number, dt: number, mode: 'title' | 'play', inset: Insets): void;
  /** Lean toward a point for a moment. */
  focus(x: number, y: number, seconds: number, zoom: number): void;
  cut(): void;
}

const MARGIN_X = 420;
const MARGIN_Y = 300;
/** The character you are fighting on must stay readable, so the camera barely leans in. */
const MAX_PUSH = 1.16;

/** What has to be in frame for a stage to read as its kanji. */
const frames = LEVELS.map((l) => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of l.strokes) {
    for (let i = 0; i < s.pts.length; i += 3) {
      const r = s.pts[i + 2]!;
      x0 = Math.min(x0, s.pts[i]! - r);
      x1 = Math.max(x1, s.pts[i]! + r);
      y0 = Math.min(y0, s.pts[i + 1]! - r);
      y1 = Math.max(y1, s.pts[i + 1]! + r);
    }
  }
  // Room for somebody standing on the highest stroke, and for a glimpse of the drop below.
  y0 = Math.max(-60, Math.min(y0 - 150, 110));
  y1 = Math.min(1140, Math.max(y1 + 70, 960));
  x0 = Math.max(-60, Math.min(x0 - 150, 260));
  x1 = Math.min(1980, Math.max(x1 + 150, 1660));
  return { x0, y0, x1, y1 };
});

/** The part of a stage that is always in the wide shot. */
export const frameOf = (level: number) => frames[level] ?? { x0: 0, y0: 0, x1: ARENA_W, y1: ARENA_H };

/** Once a round is decided the shot opens up again, so everybody sees the painting get its seal. */
const STEP_BACK = 50;

const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

export function createCamera(): CameraRig {
  const cam: Camera = { x: ARENA_W / 2, y: ARENA_H / 2, zoom: 0.6, rot: 0 };
  let snap = true;
  let fx = 0;
  let fy = 0;
  let fz = 1;
  let fT = 0;
  let fDur = 1;

  return {
    cam,
    cut() {
      snap = true;
    },
    focus(x, y, seconds, zoom) {
      fx = x;
      fy = y;
      fz = zoom;
      fT = fDur = seconds;
    },
    update(w, vw, vh, dt, mode, inset) {
      const f = frameOf(w.level);
      // The part of the screen the arena can actually be seen in.
      const aw = Math.max(120, vw - inset.left - inset.right);
      const ah = Math.max(120, vh - inset.top - inset.bottom);
      const fit = Math.min(aw / (f.x1 - f.x0), ah / (f.y1 - f.y0));
      let tx = (f.x0 + f.x1) / 2;
      let ty = (f.y0 + f.y1) / 2;
      let tz = fit;

      if (mode === 'title') {
        // Fill the strip above the menu with paper when that costs nothing of the word.
        tz = Math.max(fit, Math.min(aw / PAPER.w, fit * 1.05));
      } else if (w.phase !== Phase.Intro && !(w.phase === Phase.RoundEnd && w.phaseT > STEP_BACK)) {
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (const p of w.players) {
          if (!p.active || !p.alive) continue;
          // Look a little ahead of where people are going.
          const px = p.x + p.vx * 0.12;
          const py = clamp(p.y + p.vy * 0.06, -40, ARENA_H + 40);
          x0 = Math.min(x0, px);
          x1 = Math.max(x1, px);
          y0 = Math.min(y0, py);
          y1 = Math.max(y1, py);
        }
        if (x0 < Infinity) {
          const need = Math.min(aw / (x1 - x0 + MARGIN_X * 2), ah / (y1 - y0 + MARGIN_Y * 2));
          tz = clamp(need, fit, fit * MAX_PUSH);
          // Blend toward the box centre as we push in, so the wide shot stays composed.
          const k = clamp((tz / fit - 1) / (MAX_PUSH - 1), 0, 1);
          tx += ((x0 + x1) / 2 - tx) * (0.08 + 0.3 * k);
          ty += ((y0 + y1) / 2 - ty) * (0.08 + 0.3 * k);
        }
      }

      let rate = mode === 'title' ? 3 : 2.6;
      if (fT > 0) {
        fT -= dt;
        const k = clamp(fT / fDur, 0, 1);
        const e = k * k * (3 - 2 * k);
        tx += (fx - tx) * 0.75 * e;
        ty += (fy - ty) * 0.75 * e;
        tz *= 1 + (fz - 1) * e;
        rate = 9;
      }

      // Stay on the paper, judged by the visible part only.
      const hw = aw / 2 / tz;
      const hh = ah / 2 / tz;
      tx = clamp(tx, PAPER.x + hw, PAPER.x + PAPER.w - hw);
      ty = clamp(ty, PAPER.y + hh, PAPER.y + PAPER.h - hh);
      tx -= (inset.left - inset.right) / 2 / tz;
      ty -= (inset.top - inset.bottom) / 2 / tz;

      const a = snap ? 1 : 1 - Math.exp(-rate * dt);
      snap = false;
      cam.x += (tx - cam.x) * a;
      cam.y += (ty - cam.y) * a;
      cam.zoom *= Math.pow(tz / cam.zoom, a);
    },
  };
}
