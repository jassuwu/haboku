/** A one-fighter world on a flat floor, driven by small scripts instead of the sim. */
import { BODY_H, MAX_PLAYERS } from '../src/shared/constants.ts';
import type { LevelDef } from '../src/shared/levels/types.ts';
import { Act, Phase, W, type PlayerState, type World } from '../src/shared/types.ts';
import { WEAPONS } from '../src/shared/weapons.ts';
import { FAN, KICK, MOVE, PUNCH, SLASH, THROW, THRUST } from '../src/shared/sim/tuning.ts';

export function floorLevel(y: number, x0 = -4000, x1 = 6000): LevelDef {
  const pts: number[] = [];
  for (let x = x0; x <= x1; x += 200) pts.push(x, y + 14, 14);
  return {
    id: 'flat', kanji: '一', romaji: '', meaning: '', haiku: { jp: ['', '', ''], en: ['', '', ''] },
    strokes: [{ pts, mat: 0, chunk0: 0, hp: 255 }], chunkCount: pts.length / 3 - 1,
    spawns: [], drops: [], hazards: [], gravity: 1, backdrop: 'void', pool: 'normal',
  };
}

export function mockWorld(level: LevelDef): World {
  const player = (slot: number): PlayerState => ({
    slot, active: 0, alive: 0, hp: 100, x: 0, y: 0, vx: 0, vy: 0, facing: 1, aim: 0, buttons: 0,
    onGround: 1, groundStroke: 0, wall: 0, coyote: 0, jumpBuf: 0, airT: 0, groundT: 99,
    act: 0, actT: 0, actDur: 0, actN: 0, cool: 0, charge: 0, weapon: 0, ammo: 0, blockT: 0, guard: 1,
    stun: 0, tumble: 0, freeze: 0, burn: 0, burnBy: -1, inv: 0, lastHitBy: -1, lastHitT: 999, wins: 0, kills: 0, deaths: 0,
  });
  return {
    tick: 0, rng: 1, phase: Phase.Fight, phaseT: 200, ts: 1, level: 0, levelT: 0, round: 1, target: 5, winner: -1,
    players: Array.from({ length: MAX_PLAYERS }, (_, i) => player(i)),
    projectiles: [], pickups: [], paint: [], chunks: new Uint8Array(level.chunkCount).fill(255), hz: [0, 0, 0, 0, 0, 0, 0, 0], dropIn: 99, nextId: 1,
  };
}

/** Length in ticks the sim gives each act. */
export function durOf(act: number, n: number, weapon: number): number {
  if (act === Act.Punch) return PUNCH[n]!.dur;
  if (act === Act.Kick) return KICK.dur;
  if (act === Act.Slash) return SLASH[n]!.dur;
  if (act === Act.Thrust) return THRUST.dur;
  if (act === Act.Throw) return THROW.dur;
  if (act === Act.Gust) return FAN.dur;
  if (act === Act.Summon) return 40;
  if (act === Act.Shoot) return weapon === W.Teppo ? 30 : weapon === W.Dokyu ? 6 : 16;
  if (act === Act.Hook) return 24;
  return 40;
}

export interface Script {
  slot?: number;
  weapon?: number;
  ammo?: number;
  hp?: number;
  aim?: number;
  /** Per-tick control. t = ticks since the start. Mutates the player before integration. */
  drive?: (p: PlayerState, t: number, w: World) => void;
  /** Seconds of life before t = 0, so springs and scarf are settled. */
  settle?: number;
}

/** Set an act so that it starts at tick `at`. */
export function act(p: PlayerState, t: number, at: number, id: number, n = 0): void {
  const dur = durOf(id, n, p.weapon);
  const u = t - at;
  if (u >= 0 && u < dur) {
    p.act = id;
    p.actN = n;
    p.actT = u;
    p.actDur = dur;
    p.charge = id === Act.Charge ? Math.min(1, u / 34) : 0;
  } else if (p.act === id && p.actN === n) {
    p.act = 0;
    p.charge = 0;
  }
}

/** Move like the sim would, roughly. `floor` = ground height. */
export function integrate(p: PlayerState, floor: number): void {
  if (p.freeze > 0) {
    p.freeze--;
    return;
  }
  if (!p.onGround) {
    p.airT++;
    p.vy = Math.min(p.vy + MOVE.gravity / 60, MOVE.maxFall);
  } else p.groundT++;
  p.x += p.vx / 60;
  p.y += p.vy / 60;
  const rest = floor - BODY_H / 2;
  if (p.y >= rest && p.vy >= 0) {
    if (p.tumble > 0 && p.vy > 300) {
      p.vy *= -0.46;
      p.vx *= 0.8;
    } else {
      if (!p.onGround) p.groundT = 0;
      p.y = rest;
      p.vy = 0;
      p.onGround = 1;
      p.airT = 0;
      if (p.tumble > 0) p.vx *= 0.93;
    }
  } else if (p.y < rest - 1) p.onGround = 0;
  if (p.tumble > 0) p.tumble--;
  if (p.stun > 0) p.stun--;
}

export const ammoOf = (weapon: number): number => WEAPONS[weapon]!.ammo;
