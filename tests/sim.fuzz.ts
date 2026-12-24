/** Mashing fighters on the meanest geometry we could draw. Shared by the sim.fuzz-*.test.ts files. */
import { step } from '../src/shared/sim/index.ts';
import { MOVE } from '../src/shared/sim/tuning.ts';
import { Mat, Phase } from '../src/shared/types.ts';
import { arena, depth, makeLevel, masher, put, type Line } from './sim.helpers.ts';

/** Everything at once: crossings at mean angles, spikes, pockets, curls, tapers. */
export const nasty: Line[] = [
  { at: [100, 900, 700, 860, 1300, 930, 1850, 880], r: [14, 24, 18, 20], hp: 255 },
  { at: [300, 300, 520, 900], r: [8, 26], hp: 255 }, { at: [620, 250, 380, 880], r: [22, 10], hp: 255 },
  { at: [700, 500, 1250, 420], r: [10, 24], hp: 255 }, { at: [980, 200, 960, 900], r: [20, 14], hp: 255 },
  { at: [1100, 620, 1180, 560, 1280, 560, 1340, 640, 1300, 730, 1200, 740, 1150, 690], r: 13, hp: 255 },
  { at: [1500, 200, 1420, 500, 1560, 700, 1700, 740, 1820, 640, 1840, 480], r: [6, 20, 28, 24, 16, 8], hp: 255 },
  { at: [1450, 460, 1850, 560], r: 12, hp: 255 }, { at: [700, 700, 900, 640], r: 9, hp: 255 }, { at: [780, 760, 860, 560], r: 9, hp: 255 },
  { at: [60, 200, 60, 900], r: 20, hp: 255 }, { at: [1880, 200, 1880, 900], r: 20, hp: 255 }, { at: [60, 190, 1880, 190], r: 20, hp: 255 },
  { at: [560, 560, 760, 560], r: 11, mat: Mat.OneWay, hp: 255 }, { at: [1300, 330, 1420, 260], r: 11, mat: Mat.OneWay, hp: 255 },
];

export const starts: [number, number][] = [[200, 820], [460, 420], [830, 400], [1100, 820], [1650, 640], [1600, 820]];

export interface Report {
  /** Deepest any body was ever inside still ink. */
  worst: number;
  where: string;
  escaped: number;
  /** Things that must never happen, described. */
  wrong: string[];
}

export function fuzz(lines: Line[], seeds: number[], ticks: number): Report {
  const lvl = makeLevel(lines);
  const r: Report = { worst: 0, where: '', escaped: 0, wrong: [] };
  for (const seed of seeds) {
    const w = arena(lvl, 6, seed);
    w.phase = Phase.Lobby; // No sudden death.
    const m = w.players.map((_, i) => masher(seed * 31 + i));
    w.players.forEach((p, i) => put(p, ...starts[i]!));
    const px = w.players.map((p) => p.x);
    const py = w.players.map((p) => p.y);
    for (let t = 0; t < ticks; t++) {
      step(w, m.map((f) => f()));
      for (let i = 0; i < 6; i++) {
        const p = w.players[i]!;
        const at = () => `seed ${seed} tick ${t} slot ${i} at ${p.x.toFixed(1)},${p.y.toFixed(1)} v ${p.vx.toFixed(0)},${p.vy.toFixed(0)}`;
        if (!p.alive) {
          p.alive = 1;
          p.hp = 100;
          put(p, ...starts[i]!);
          p.tumble = p.stun = 0;
        } else {
          if (!Number.isFinite(p.x + p.y + p.vx + p.vy + p.hp)) r.wrong.push('NaN ' + at());
          if (Math.hypot(p.x - px[i]!, p.y - py[i]!) > MOVE.maxSpeed / 60 + 32) r.wrong.push('teleport ' + at());
          const d = depth(w, p, false);
          if (d > r.worst) {
            r.worst = d;
            r.where = at();
          }
          if (p.x < 60 || p.x > 1880 || p.y < 190 || p.y > 940) r.escaped++;
        }
        px[i] = p.x;
        py[i] = p.y;
      }
      // Bodies thrown at walls as fast as anything ever moves.
      if (t % 97 === 0)
        for (const p of w.players) {
          p.vx = Math.cos(t + p.slot) * 3300;
          p.vy = Math.sin(t + p.slot) * 3300;
          p.tumble = (t % 2) * 30;
          p.onGround = 0;
        }
    }
  }
  return r;
}
