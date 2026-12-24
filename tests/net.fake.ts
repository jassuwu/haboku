/**
 * A tiny stand-in for the real simulation: same contract, a flat floor, one gun, sudden death.
 * Small enough that a failing net test is a net bug.
 */
import type { MakeBot } from '../src/shared/bot/api.ts';
import type { Sim } from '../src/shared/sim/api.ts';
import { rngFloat, rngNext } from '../src/shared/rng.ts';
import { Btn, Ev, HitKind, P, Phase, type PlayerState, type SimEvent, type World } from '../src/shared/types.ts';

export const FLOOR = 800;
const LEVELS = [40, 60, 80]; // chunk counts; 0 is the lobby
const INTRO = 40;
const ROUND_END = 60;

const roll = (w: World) => rngFloat((w.rng = rngNext(w.rng)));

const player = (slot: number): PlayerState => ({
  slot, active: 0, alive: 0, hp: 0, x: 0, y: 0, vx: 0, vy: 0, facing: 1, aim: 0, buttons: 0, onGround: 0, groundStroke: -1, wall: 0, coyote: 0, jumpBuf: 0,
  airT: 0, groundT: 0, act: 0, actT: 0, actDur: 0, actN: 0, cool: 0, charge: 0, weapon: 0, ammo: 0, blockT: 0, guard: 1, stun: 0, tumble: 0, freeze: 0, burn: 0,
  burnBy: -1, inv: 0, lastHitBy: -1, lastHitT: 0, wins: 0, kills: 0, deaths: 0,
});

function stage(w: World, level: number) {
  w.level = level;
  w.levelT = 0;
  w.chunks = new Uint8Array(LEVELS[level]!).fill(200);
  w.projectiles = [];
  w.pickups = [];
  w.paint = [];
}
function place(w: World, p: PlayerState) {
  p.alive = 1;
  p.hp = 100;
  p.x = 200 + p.slot * 280;
  p.y = FLOOR;
  p.vx = p.vy = p.cool = p.stun = 0;
  p.onGround = 1;
  p.inv = 30;
  void w;
}
const ev = (w: World, out: SimEvent[] | undefined, t: number, e: Partial<SimEvent>) => out?.push({ t, tick: w.tick, a: -1, b: -1, k: 0, v: 0, x: 0, y: 0, dx: 0, dy: 0, ...e });

/** Announced at the start of the next tick, like the real one. */
function setPhase(w: World, phase: number) {
  w.phase = phase;
  w.phaseT = 0;
}
function nextRound(w: World) {
  w.round++;
  w.winner = -1;
  w.ts = 1;
  stage(w, 1 + Math.floor(roll(w) * 2));
  for (const p of w.players) if (p.active) place(w, p);
  setPhase(w, Phase.Intro);
}
function hurt(w: World, v: PlayerState, by: number, dmg: number, dx: number, out?: SimEvent[]) {
  if (!v.alive || v.inv > 0) return;
  v.hp -= dmg;
  v.vx = dx;
  v.vy = -300;
  v.onGround = 0;
  v.stun = 8;
  v.lastHitBy = by;
  ev(w, out, Ev.Hit, { a: by, b: v.slot, k: HitKind.Pierce, v: dmg, x: v.x, y: v.y, dx: v.vx, dy: v.vy });
  if (v.hp > 0) return;
  v.alive = 0;
  v.airT = 0;
  v.deaths++;
  if (by >= 0 && by !== v.slot) w.players[by]!.kills++;
  ev(w, out, Ev.Death, { a: by, b: v.slot, k: HitKind.Pierce, x: v.x, y: v.y, dx: v.vx, dy: v.vy });
}

export const fakeSim: Sim = {
  createWorld(o) {
    const w: World = {
      tick: 0, rng: o.seed | 0, phase: Phase.Lobby, phaseT: 0, ts: 1, level: 0, levelT: 0, round: 0, target: o.target ?? 3, winner: -1,
      players: Array.from({ length: 6 }, (_, i) => player(i)), projectiles: [], pickups: [], paint: [], chunks: new Uint8Array(0), hz: new Array(8).fill(0), dropIn: 60, nextId: 1,
    };
    stage(w, o.level ?? 0);
    return w;
  },
  step(w, inputs, out) {
    w.tick++;
    if (w.phaseT === 0) ev(w, out, Ev.Phase, { k: w.phase, v: w.round, a: w.winner });
    w.phaseT++;
    w.levelT += w.ts;
    const dt = w.ts / 60;
    const frozen = w.phase === Phase.Intro;
    for (const p of w.players) {
      if (!p.active) continue;
      const inp = inputs[p.slot] ?? { buttons: 0, aim: p.aim };
      const was = p.buttons;
      const edge = inp.buttons & ~was;
      p.buttons = inp.buttons;
      p.aim = inp.aim;
      p.cool = Math.max(0, p.cool - w.ts);
      p.stun = Math.max(0, p.stun - w.ts);
      p.inv = Math.max(0, p.inv - w.ts);
      if (!p.alive) {
        p.airT += w.ts;
        if (w.phase === Phase.Lobby && p.airT > 60) {
          place(w, p);
          p.airT = 0;
          ev(w, out, Ev.Respawn, { a: p.slot, b: p.slot, x: p.x, y: p.y });
        }
        continue;
      }
      if (frozen) continue;
      if (p.stun <= 0) {
        const dir = (inp.buttons & Btn.Right ? 1 : 0) - (inp.buttons & Btn.Left ? 1 : 0);
        p.vx += (dir * 560 - p.vx) * 0.25;
        if (edge & Btn.Jump && p.onGround) {
          p.vy = -1000;
          p.onGround = 0;
          p.airT = 0;
          ev(w, out, Ev.Jump, { a: p.slot, x: p.x, y: p.y });
        }
        if (inp.buttons & Btn.Attack && p.cool <= 0) {
          p.cool = 6;
          const dx = Math.cos(p.aim);
          const dy = Math.sin(p.aim);
          w.projectiles.push({ id: w.nextId++, kind: P.Bolt, owner: p.slot, x: p.x + dx * 40, y: p.y - 10, vx: dx * 1500, vy: dy * 1500, life: 60, age: 0, a: 0, b: 0, hit: 0, stuck: -1 });
          ev(w, out, Ev.Shoot, { a: p.slot, k: P.Bolt, x: p.x, y: p.y, dx, dy });
        }
      }
      p.x = Math.min(1900, Math.max(20, p.x + p.vx * dt));
      if (!p.onGround) {
        p.airT += w.ts;
        p.vy += 2700 * dt;
        p.y += p.vy * dt;
        if (p.y >= FLOOR) {
          ev(w, out, Ev.Land, { a: p.slot, v: p.vy, x: p.x, y: FLOOR });
          p.y = FLOOR;
          p.vy = 0;
          p.onGround = 1;
          p.groundT = 0;
        }
      } else p.groundT += w.ts;
    }
    for (let i = w.projectiles.length - 1; i >= 0; i--) {
      const q = w.projectiles[i]!;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.age += w.ts;
      q.life -= w.ts;
      let gone = q.life <= 0;
      for (const v of w.players) {
        if (v.slot === q.owner || !v.alive || gone || Math.abs(v.x - q.x) > 26 || Math.abs(v.y - q.y) > 50) continue;
        hurt(w, v, q.owner, 13, Math.sign(q.vx) * 420, out);
        gone = true;
      }
      if (!gone && q.y > FLOOR + 40) {
        const c = Math.min(w.chunks.length - 1, Math.max(0, Math.floor((q.x / 1920) * w.chunks.length)));
        w.chunks[c] = Math.max(0, w.chunks[c]! - 60);
        gone = true;
      }
      if (gone) w.projectiles.splice(i, 1);
    }
    if (w.phase === Phase.Intro && w.phaseT >= INTRO) setPhase(w, Phase.Fight);
    else if (w.phase === Phase.Fight) {
      const left = w.players.filter((p) => p.active && p.alive);
      if (left.length <= 1) {
        w.winner = left[0]?.slot ?? -1;
        if (left[0]) left[0].wins++;
        w.ts = 0.2;
        setPhase(w, Phase.RoundEnd);
      }
    } else if (w.phase === Phase.RoundEnd) {
      w.ts = Math.min(1, w.ts + 0.02);
      if (w.phaseT >= ROUND_END) {
        if (w.players.some((p) => p.wins >= w.target)) setPhase(w, Phase.MatchEnd);
        else nextRound(w);
      }
    }
  },
  cloneWorld: (w) => structuredClone(w),
  copyWorld(d, s) {
    const { players } = d;
    s.players.forEach((p, i) => Object.assign(players[i]!, p));
    return Object.assign(d, s, {
      players,
      projectiles: s.projectiles.map((q) => ({ ...q })),
      pickups: [],
      paint: [],
      chunks: s.chunks.slice(),
      hz: s.hz.slice(),
    });
  },
  addPlayer(w, slot) {
    Object.assign(w.players[slot]!, player(slot), { active: 1 });
    if (w.phase === Phase.Lobby) place(w, w.players[slot]!);
  },
  removePlayer(w, slot) {
    Object.assign(w.players[slot]!, player(slot));
  },
  startMatch(w) {
    w.round = 0;
    for (const p of w.players) p.wins = p.kills = p.deaths = 0;
    nextRound(w);
  },
  toLobby(w) {
    w.round = 0;
    w.winner = -1;
    w.ts = 1;
    stage(w, 0);
    for (const p of w.players) if (p.active) place(w, p);
    setPhase(w, Phase.Lobby);
  },
};

/** Paces about and shoots at the nearest body. */
export const fakeBot: MakeBot = (slot, _skill, seed) => {
  const out = { buttons: 0, aim: 0 };
  return {
    slot,
    think(w) {
      const t = w.tick + (seed % 211);
      const me = w.players[slot]!;
      let best = 1e9;
      for (const p of w.players) {
        if (p.slot === slot || !p.alive || Math.abs(p.x - me.x) > best) continue;
        best = Math.abs(p.x - me.x);
        out.aim = Math.atan2(p.y - me.y, p.x - me.x);
      }
      out.buttons = (t >> 5) % 3 === 0 ? Btn.Left : (t >> 5) % 3 === 1 ? Btn.Right : 0;
      if (t % 47 < 6) out.buttons |= Btn.Jump;
      if (t % 60 < 20) out.buttons |= Btn.Attack;
      return out;
    },
  };
};
