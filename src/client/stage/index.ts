/** The stage: the character people fight on and everything painted around it. */
import type { InkRenderer } from '../gfx/api.ts';
import { SUMI } from '../../shared/identity.ts';
import { LEVELS } from '../../shared/levels/index.ts';
import { Hz } from '../../shared/levels/types.ts';
import type { LevelDef } from '../../shared/levels/types.ts';
import { hash } from '../../shared/rng.ts';
import { Ev } from '../../shared/types.ts';
import type { SimEvent, World } from '../../shared/types.ts';
import type { CreateStage, Stage } from './api.ts';
import { makeBackdrop } from './backdrop/index.ts';
import type { Backdrop } from './backdrop/index.ts';
import { makeBigBrush } from './brush.ts';
import { bakeFude, drawFude } from './fude.ts';
import { makeGround } from './ground.ts';
import type { Ground } from './ground.ts';
import { clamp01 } from './ink.ts';
import { makeScript } from './script.ts';
import type { Script, Tip } from './script.ts';
import { makeSea } from './sea.ts';
import { drawAsh, drawBolt, drawFlare, drawOmen, drawRain, makeWind } from './sky.ts';
import type { Bolt } from './sky.ts';

/** Ticks of warning before every hazard: WARN in shared/sim/hazards.ts. */
const WARN = 60;
const MAX_BOLTS = 4;

export const createStage: CreateStage = () => stageFrom((i) => LEVELS[i]);

/** Same thing over any set of levels; the dev page uses it for hand-made ones. */
export function stageFrom(levelOf: (index: number) => LevelDef | undefined): Stage & { busy(): boolean } {
  let level: LevelDef | undefined;
  let ground: Ground | null = null;
  let script: Script | null = null;
  let sheet: Backdrop | null = null;
  const sea = makeSea();
  const wind = makeWind();
  const brush = makeBigBrush();
  const tip: Tip = { x: 0, y: 0, down: 0, up: 1, dx: 0, dy: 0, r: 40 };
  const bolts: Bolt[] = [];
  let clock = 0;
  let step = 0;
  /** Break events arrive in clumps; only so many deserve a splash each frame. */
  let spray = 0;
  let has = 0;
  /** Full strength of this stage's wind. */
  let gale = 1;

  const open = (w: World): void => {
    const next = levelOf(w.level);
    if (!next || next === level) return;
    level = next;
    ground = makeGround(next);
    script = makeScript(next);
    has = 0;
    for (const h of next.hazards) {
      has |= 1 << h.type;
      if (h.type === Hz.Wind) gale = h.params.accel || 1;
    }
    sea.reset();
    brush.reset();
    bolts.length = 0;
  };
  const on = (hz: number): boolean => (has & (1 << hz)) !== 0;

  return {
    /** The sheet is still being painted. */
    busy: () => sheet !== null,

    enter(r, w) {
      level = undefined;
      open(w);
      if (!level) return;
      sheet = makeBackdrop(r, level, (w.rng ^ Math.imul(w.round + 1, 0x9e3779b1)) >>> 0);
      sheet.step();
    },

    update(w, dt, time) {
      open(w);
      clock = time;
      step = dt;
      spray = 0;
      ground?.update(dt);
      if (on(Hz.Flood) || on(Hz.Sea)) sea.update(w.hz[0]!, on(Hz.Flood) ? 0.75 : 0.35, dt, time);
      if (on(Hz.Wind)) wind.update(w.hz[1]! / gale, dt);
      for (let i = bolts.length - 1; i >= 0; i--) {
        bolts[i]!.age += dt;
        if (bolts[i]!.age > 0.4) bolts.splice(i, 1);
      }
    },

    onEvent(e, _w, r) {
      if (!level || !ground) return;
      if (e.t === Ev.Break) {
        if (spray++ > 9) return;
        const color = ground.colorOf(e.v);
        const size = level.strokes[e.v]?.pts[2] ?? 30;
        r.burst({ x: e.x, y: e.y, color, count: 9, dx: e.dx, dy: e.dy - 0.3, speed: 420, cone: 2.4, size: [2, size * 0.24], gravity: 1500, life: 0.9, stain: 0.7 });
        r.splat({ x: e.x, y: e.y, r: size * (0.45 + hash(e.k, e.tick) * 0.35), color, ink: 0.4, wet: 0.6, seed: e.k * 7 + 3 });
      } else if (e.t === Ev.Splash) {
        if (!on(Hz.Flood) && !on(Hz.Sea)) return;
        const body = e.b >= 0;
        sea.splash(e.x, body ? 1 : 0.35);
        const y = sea.surface(e.x);
        r.burst({ x: e.x, y: y - 6, color: SUMI, count: body ? 26 : 8, dx: 0, dy: -1, speed: body ? 720 : 380, cone: 0.62, size: [2, body ? 9 : 5], gravity: 1700, life: 1.1, stain: 0.45 });
      } else if (e.t === Ev.Bounce) {
        ground.spring(e.x, e.y, e.dx, e.dy, Math.abs(e.v));
      } else if (e.t === Ev.Bolt && e.v === 1) {
        if (bolts.length >= MAX_BOLTS) bolts.shift();
        bolts.push({ x0: e.x, y0: e.y, x1: e.dx, y1: e.dy, age: 0, seed: e.tick & 1023 });
        r.splat({ x: e.dx, y: e.dy, r: 26, color: SUMI, ink: 0.55, wet: 0.5, dy: -1, spread: 0.4, seed: e.tick });
        r.burst({ x: e.dx, y: e.dy, color: SUMI, count: 18, dx: 0, dy: -1, speed: 640, cone: 1.3, size: [2, 7], gravity: 1400, life: 0.8, stain: 0.6 });
      }
    },

    draw(r, w, written) {
      open(w);
      if (!level || !ground || !script) return;
      if (sheet && !sheet.step()) sheet = null;

      const hz = w.hz;
      if (written >= 1) {
        if (on(Hz.Embers)) {
          drawAsh(r, clock, 80);
          drawFlare(r, hz[2]!, hz[3]!, WARN, clock);
        }
        if (on(Hz.Wind)) wind.draw(r, clock);
        if (on(Hz.Rain)) drawRain(r, hz[1]!, hz[2]!, hz[3]!, WARN, clock);
        if (on(Hz.Storm)) drawOmen(r, hz[1]!, hz[2]!, 1080, WARN, clock);
      }
      ground.draw(r, w.chunks, w.levelT, clock, written, script);
      if (w.paint.length) drawFude(r, w);
      if (on(Hz.Flood) || on(Hz.Sea)) sea.draw(r, clamp01(written * 1.4), clock);
      for (const b of bolts) drawBolt(r, b);

      brush.follow(written < 1 && script.tip(written, w.levelT, tip) ? tip : null, step, w.players);
      brush.draw(r);
    },

    brushTip(w, written) {
      open(w);
      return script?.tip(written, w.levelT, tip) ? tip : null;
    },

    bake(r, w) {
      open(w);
      if (!level || !ground) return;
      sheet?.finish();
      sheet = null;
      ground.bake(r, w.chunks, w.levelT);
      bakeFude(r, w);
      if (on(Hz.Flood) || on(Hz.Sea)) {
        sea.update(w.hz[0]!, on(Hz.Flood) ? 0.75 : 0.35, 0, clock);
        sea.bake(r);
      }
    },
  };
}

