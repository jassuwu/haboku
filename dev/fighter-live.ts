/** Real sim, scripted inputs. window.__goto(tick) advances to a tick and draws it. */
import { Btn, Ev, P, Phase, W, type Input, type SimEvent, type World } from '../src/shared/types.ts';
import { LEVELS, levelIndex } from '../src/shared/levels/index.ts';
import { applyPose, strokePose } from '../src/shared/levels/motion.ts';
import * as sim from '../src/shared/sim/index.ts';
import { WEAPONS } from '../src/shared/weapons.ts';
import { createActors } from '../src/client/fighter/index.ts';
import type { InkRenderer } from '../src/client/gfx/api.ts';

const R = Btn.Right;
const L = Btn.Left;
const A = Btn.Attack;
const Jm = Btn.Jump;

interface Actor {
  /** Offset from the pair's meeting point, facing right = +1. */
  x: number;
  weapon?: number;
  hp?: number;
  /** Buttons and aim at tick t. */
  play?: (t: number, w: World) => [number, number];
}
interface Scene {
  actors: Actor[];
  each?: (w: World, t: number) => void;
}
/** Hold a button from a to b. */
const at = (t: number, a: number, b: number, btn: number) => (t >= a && t < b ? btn : 0);
const toward = (w: World, a: number, b: number): number => Math.atan2(w.players[b]!.y - 6 - w.players[a]!.y, w.players[b]!.x - w.players[a]!.x);

const attack = (weapon: number, gap: number, press: (t: number) => number, hp = 100): Scene => ({
  actors: [{ x: -gap / 2, weapon, play: (t, w) => [press(t), toward(w, 0, 1)] }, { x: gap / 2, hp }],
});
let perch = 0;
const SCENES: Record<string, Scene> = {
  fists: attack(W.None, 70, (t) => at(t, 10, 12, A) | at(t, 24, 26, A) | at(t, 38, 40, A)),
  slash: attack(W.Katana, 120, (t) => at(t, 10, 12, A), 30),
  slashrun: attack(W.Katana, 420, (t) => at(t, 0, 40, R) | at(t, 26, 28, A), 30),
  combo: attack(W.Katana, 100, (t) => at(t, 10, 12, A) | at(t, 27, 29, A)),
  spear: attack(W.Yari, 170, (t) => at(t, 10, 12, A), 30),
  teppo: attack(W.Teppo, 420, (t) => at(t, 10, 12, A), 80),
  dokyu: attack(W.Dokyu, 420, (t) => at(t, 10, 90, A)),
  bow: attack(W.Yumi, 520, (t) => at(t, 10, 55, A)),
  stars: attack(W.Shuriken, 420, (t) => at(t, 10, 12, A) | at(t, 40, 42, A)),
  bomb: attack(W.Bakudan, 420, (t) => at(t, 10, 12, A), 60),
  gust: attack(W.Kaze, 160, (t) => at(t, 10, 12, A)),
  flame: attack(W.Hi, 210, (t) => at(t, 10, 80, A), 40),
  thunder: attack(W.Kaminari, 420, (t) => at(t, 10, 60, A), 50),
  hook: attack(W.Kusari, 420, (t) => at(t, 10, 12, A)),
  paint: { actors: [{ x: 0, weapon: W.Fude, play: (t) => [at(t, 10, 120, A), -0.9 + t * 0.02] }] },
  dragon: attack(W.Ryu, 760, (t) => at(t, 20, 22, A), 100),
  throw: attack(W.Yari, 420, (t) => at(t, 10, 12, Btn.Throw), 60),
  parry: { actors: [{ x: -55, weapon: W.Katana, play: (t, w) => [at(t, 10, 12, A), toward(w, 0, 1)] }, { x: 55, play: (t, w) => [at(t, 8, 60, Btn.Block), toward(w, 1, 0)] }] },
  block: { actors: [{ x: -55, weapon: W.Katana, play: (t, w) => [at(t, 30, 32, A) | at(t, 60, 62, A) | at(t, 90, 92, A), toward(w, 0, 1)] }, { x: 55, play: (t, w) => [at(t, 2, 200, Btn.Block), toward(w, 1, 0)] }] },
  run: { actors: [{ x: -300, weapon: 0, play: (t) => [at(t, 5, 60, R) | at(t, 60, 110, L) | at(t, 30, 44, Jm), t < 60 ? 0 : Math.PI] }] },
  wall: {
    actors: [{ x: 0, play: (t) => [at(t, 0, 46, L) | at(t, 44, 56, Jm) | at(t, 46, 70, R) | at(t, 70, 140, L), t < 46 ? Math.PI - 0.1 : 0.1] }],
    each: (w, t) => {
      const p = w.players[0]!;
      if (t === -40) perch = p.y;
      if (t < 0) {
        p.y = perch;
        p.vy = 0;
      }
    },
  },
  // Drops through nothing, stands under a bar with cloth above it: the scarf may not catch.
  under: {
    actors: [{ x: 0 }],
    each: (w, t) => {
      const p = w.players[0]!;
      if (t === -40) perch = p.y;
      if (t < 0) p.y = perch - 90;
      if (t === 0) p.y = perch;
      p.vy = Math.min(p.vy, 200);
    },
  },
  // Every tell at once, side by side: burning, spawn protection, thunder charging, bow drawn, dizzy.
  tells: {
    actors: [{ x: -260 }, { x: -130 }, { x: 0, weapon: W.Kaminari, play: () => [A, -0.2] }, { x: 130, weapon: W.Yumi, play: () => [A, -0.2] }, { x: 260 }],
    each: (w) => {
      for (const p of w.players) p.hp = 100;
      w.players[0]!.burn = 60;
      w.players[1]!.inv = 40;
      w.players[4]!.stun = 30;
    },
  },
  mayhem: {
    actors: [0, 1, 2, 3, 4, 5].map((i) => ({ x: (i - 2.5) * 150, weapon: [W.Dokyu, W.Hi, W.Katana, W.Ryu, W.Fude, W.Kusari][i]!, play: (t: number, w: World) => [(t + i * 5) % 50 < 34 ? A : at(t % 40, 0, 8, Jm), toward(w, i, (i + 1 + ((t / 60) | 0)) % 6)] as [number, number] })),
    each: (w) => {
      for (const p of w.players) if (p.active) {
        p.ammo = Math.max(p.ammo, 3);
      }
    },
  },
  slips: {
    actors: [{ x: -200 }],
    each: (w, t) => {
      if (t !== 2) return;
      for (let i = 1; i <= 13; i++) w.pickups.push({ id: 900 + i, weapon: i, ammo: 1, x: 250 + i * 105, y: 130 + (i % 3) * 50, vx: 0, vy: 100, rot: 0, onGround: 0, life: 1080 });
    },
  },
};

export function live(ink: InkRenderer, q: URLSearchParams): (tick: number) => void {
  const name = q.get('live')!;
  const scene = SCENES[name] ?? SCENES.slash!;
  const li = Math.max(0, q.has('level') ? levelIndex(q.get('level')!) : LEVELS.findIndex((l) => l.id === 'ichi'));
  const def = LEVELS[li]!;
  const w = sim.createWorld({ seed: Number(q.get('seed') ?? 1), level: li });
  w.phase = Phase.Fight;
  w.phaseT = 200;
  const s0 = def.spawns[Number(q.get('spawn') ?? 0)]!;
  scene.actors.forEach((a, i) => {
    sim.addPlayer(w, i);
    const p = w.players[i]!;
    p.active = p.alive = 1;
    p.inv = 0;
    p.x = Number(q.get('x') ?? s0[0]) + a.x;
    p.y = Number(q.get('y') ?? s0[1] - 90);
    p.vx = p.vy = 0;
    p.hp = a.hp ?? 100;
    p.weapon = a.weapon ?? 0;
    p.ammo = WEAPONS[p.weapon]!.ammo;
    p.aim = a.x <= 0 ? 0 : Math.PI;
    p.facing = a.x <= 0 ? 1 : -1;
  });
  w.dropIn = 1e9;
  const actors = createActors();
  const inputs: Input[] = [];
  const out: SimEvent[] = [];
  const z = Number(q.get('zoom') ?? 1);
  const cam = { x: Number(q.get('x') ?? s0[0]), y: q.has('y') ? Number(q.get('y')) + 90 : s0[1] - 60, zoom: z, rot: 0 };
  let t = -40;
  let time = 0;
  const pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };
  const pt = { x: 0, y: 0 };

  const tick = () => {
    scene.each?.(w, t);
    scene.actors.forEach((a, i) => {
      const p = w.players[i]!;
      const r = a.play?.(t, w);
      inputs[i] = { buttons: r && t >= 0 ? r[0] : 0, aim: r ? r[1] : p.aim };
    });
    w.phase = Phase.Fight;
    out.length = 0;
    sim.step(w, inputs, out);
    t++;
    time += 1 / 60;
    actors.update(w, 1 / 60, time);
    for (const e of out) {
      actors.onEvent(e, w);
      if (e.t === Ev.Paint) void P;
    }
  };
  const draw = () => {
    ink.begin(cam, time, 1 / 60);
    def.strokes.forEach((s, si) => {
      strokePose(s.motion, w.levelT, pose);
      const n = s.pts.length / 3;
      let run: number[] = [];
      const flush = () => {
        if (run.length >= 8) ink.draw({ pts: run, color: 0x17130f, seed: si + 1, fray: 0.4, layer: 'back' });
        run = [];
      };
      for (let i = 0; i < n; i++) {
        applyPose(pose, s.pts[i * 3]!, s.pts[i * 3 + 1]!, pt);
        run.push(pt.x, pt.y, s.pts[i * 3 + 2]!, 0.8);
        if (i < n - 1 && w.chunks[s.chunk0 + i] === 0) flush();
      }
      flush();
    });
    for (const s of w.paint) ink.draw({ pts: [s.x1, s.y1, s.r, 0.9, s.x2 + 0.1, s.y2, s.r, 0.9], color: 0x17130f, seed: s.id, fray: 0, layer: 'back' });
    actors.draw(ink, w);
    ink.end();
  };
  while (t < -1) tick();
  return (n: number) => {
    while (t < n) {
      tick();
      if (t < n) {
        // Stains are laid down while drawing, so nothing may be skipped.
        ink.begin(cam, time, 1 / 60);
        actors.draw(ink, w);
        ink.end();
      }
    }
    draw();
  };
}
