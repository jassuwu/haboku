/**
 * Somebody who has never played: walks at people, mashes, aims late and badly, never guards, jumps
 * when stuck. Not a bot anybody should meet; a yardstick for "easy".
 */
import { makeRng } from '../src/shared/rng.ts';
import type { Bot } from '../src/shared/bot/api.ts';
import { Btn, Mat, W, type Input, type World } from '../src/shared/types.ts';
import { LEVELS } from '../src/shared/levels/index.ts';

/** Ink somewhere below (x, y), going by the stage as drawn. */
function ground(w: World, x: number, y: number): boolean {
  for (const s of LEVELS[w.level].strokes) {
    if (s.mat === Mat.Deadly) continue;
    for (let i = 0; i < s.pts.length; i += 3) {
      if (s.pts[i + 1] > y && Math.abs(s.pts[i] - x) < 40 && w.chunks[Math.min(s.chunk0 + i / 3, s.chunk0 + s.pts.length / 3 - 2)]) return true;
    }
  }
  return false;
}

export function makeNovice(slot: number, seed: number): Bot {
  const rand = makeRng(seed * 77 + slot);
  const out: Input = { buttons: 0, aim: 0 };
  const past: { x: number; y: number }[] = [];
  let dir = 0;
  let until = 0;
  let jump = 0;
  let click = 0;
  let wob = 0;
  let lastX = 0;
  let still = 0;
  return {
    slot,
    think(w: World) {
      const p = w.players[slot];
      out.buttons = 0;
      if (!p.alive) return out;
      let fx = 960;
      let fy = 500;
      let d = Infinity;
      for (const q of w.players) {
        if (q === p || !q.alive) continue;
        const e = Math.hypot(q.x - p.x, q.y - p.y);
        if (e < d) {
          d = e;
          fx = q.x;
          fy = q.y;
        }
      }
      past.push({ x: fx, y: fy });
      if (past.length > 22) past.shift();
      const seen = past[0];
      let gx = seen.x;
      let gy = seen.y;
      if (p.weapon === W.None && w.pickups.length) {
        const k = w.pickups.reduce((a, b) => (Math.abs(a.x - p.x) < Math.abs(b.x - p.x) ? a : b));
        gx = k.x;
        gy = k.y;
      }
      still = Math.abs(p.x - lastX) < 1.5 ? still + 1 : 0;
      lastX = p.x;
      if (w.tick >= until) {
        until = w.tick + 14 + rand() * 30;
        dir = Math.abs(gx - p.x) < 50 ? 0 : gx > p.x ? 1 : -1;
        if (rand() < 0.15) dir = -dir;
        if (jump <= 0 && (gy < p.y - 70 ? rand() < 0.7 : rand() < 0.2)) jump = 6 + rand() * 22;
      }
      if (still > 24 && dir && jump <= 0) jump = 24;
      // They do see holes, most of the time.
      let go = dir;
      if (dir && !ground(w, p.x + dir * 80, p.y)) go = p.onGround ? (rand() < 0.03 ? dir : 0) : ground(w, p.x - dir * 60, p.y) ? -dir : dir;
      if (!go && jump > 0 && p.onGround) jump = 0;
      if (go > 0) out.buttons |= Btn.Right;
      if (go < 0) out.buttons |= Btn.Left;
      if (jump > 0) {
        jump--;
        out.buttons |= Btn.Jump;
      }
      wob += (rand() - 0.5) * 0.12 - wob * 0.05;
      const a = Math.atan2(seen.y - p.y, seen.x - p.x) + wob;
      out.aim += Math.atan2(Math.sin(a - out.aim), Math.cos(a - out.aim)) * 0.14;
      const hold = p.weapon === W.Yumi || p.weapon === W.Kaminari || p.weapon === W.Dokyu || p.weapon === W.Hi;
      if (click > 0) {
        click--;
        out.buttons |= Btn.Attack;
      } else if (d < (p.weapon === W.None || p.weapon === W.Katana || p.weapon === W.Yari ? 210 : 800) && rand() < 0.07) click = hold ? 20 + rand() * 30 : 3;
      return out;
    },
  };
}
