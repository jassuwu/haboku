import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/shared/levels/index.ts';
import { Hz } from '../src/shared/levels/types.ts';
import { addPlayer, cloneWorld, createWorld, step } from '../src/shared/sim/index.ts';
import { Btn, Ev, HitKind, P, Phase, type Input, type SimEvent, type World } from '../src/shared/types.ts';

const weather: number[] = [Hz.Rain, Hz.Storm, Hz.Embers, Hz.Wind];
const withHazards = LEVELS.map((l, i) => [`${l.kanji} ${l.id}`, i] as const).filter(([, i]) => LEVELS[i]!.hazards.length);

function fight(index: number, seed: number, n = 3): World {
  const w = createWorld({ seed, level: index });
  w.phase = Phase.Fight;
  w.phaseT = 1;
  for (let i = 0; i < n; i++) addPlayer(w, i);
  const l = LEVELS[index]!;
  w.players.forEach((p, i) => {
    if (i >= n) return;
    Object.assign(p, { alive: 1, hp: 100, inv: 0, x: l.spawns[i]![0], y: l.spawns[i]![1] - 46.5 });
  });
  return w;
}
/** Deterministic fidgeting. */
const fidget = (t: number, slot: number): Input => ({
  buttons: ((t + slot * 37) % 90 < 40 ? Btn.Left : Btn.Right) | ((t + slot * 11) % 50 < 20 ? Btn.Jump : 0) | ((t + slot * 5) % 30 < 3 ? Btn.Attack : 0),
  aim: slot,
});
const run = (w: World, from: number, to: number, out?: SimEvent[]): void => {
  for (let t = from; t < to; t++) step(w, w.players.map((_, i) => fidget(t, i)), out);
};

describe('hazards', () => {
  it.each(withHazards)('%s: same seed, same weather, also after a rewind', (_, i) => {
    const a = fight(i, 5), b = fight(i, 5);
    run(a, 0, 700);
    run(b, 0, 300);
    const c = cloneWorld(b);
    run(b, 300, 700);
    run(c, 300, 700);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it.each(withHazards.filter(([, i]) => LEVELS[i]!.hazards.some((h) => weather.includes(h.type))))('%s: says so a second before it hurts', (_, i) => {
    const w = fight(i, 9);
    const kind = LEVELS[i]!.hazards.find((h) => weather.includes(h.type))!.type;
    let warned = -1, struck = 0;
    for (let t = 0; t < 1200; t++) {
      const out: SimEvent[] = [];
      for (const p of w.players) if (p.active) Object.assign(p, { alive: 1, hp: 100, burn: 0 });
      const known = w.nextId;
      step(w, [], out);
      if (out.some((e) => e.t === Ev.Telegraph && e.k === kind)) warned = w.tick;
      const now =
        kind === Hz.Rain ? w.projectiles.some((p) => p.kind === P.Rain && p.id >= known) :
        kind === Hz.Storm ? out.some((e) => e.t === Ev.Bolt && e.v === 1) :
        kind === Hz.Wind ? out.some((e) => e.t === Ev.Gust) :
        w.projectiles.filter((p) => p.kind === P.Ember && p.id >= known).length > 3;
      if (!now) continue;
      struck++;
      expect(warned).toBeGreaterThan(0);
      expect(w.tick - warned).toBeGreaterThanOrEqual(55);
      expect(w.tick - warned).toBeLessThan(130);
    }
    expect(struck).toBeGreaterThan(1);
  });

  it('the sea drowns people, blames whoever threw them in, and swallows talismans', () => {
    const i = LEVELS.findIndex((l) => l.id === 'kawa');
    const w = fight(i, 1, 2);
    const y = w.hz[0]!;
    Object.assign(w.players[0]!, { x: 720, y: y - 60, vy: 600, lastHitBy: 1, lastHitT: 5 });
    w.pickups.push({ id: w.nextId++, weapon: 1, ammo: 5, x: 1180, y: y - 20, vx: 0, vy: 300, rot: 0, onGround: 0, life: 900 });
    const out: SimEvent[] = [];
    for (let t = 0; t < 30; t++) step(w, [], out);
    expect(out.find((e) => e.t === Ev.Death)).toMatchObject({ b: 0, a: 1, k: HitKind.Drown });
    expect(out.filter((e) => e.t === Ev.Splash).length).toBeGreaterThanOrEqual(2);
    expect(w.pickups.length).toBe(0);
  });

  it('the flood rises, holds and falls on schedule; in 終 it only rises', () => {
    for (const [id, falls] of [['mizu', true], ['owari', false]] as const) {
      const i = LEVELS.findIndex((l) => l.id === id);
      const p = LEVELS[i]!.hazards[0]!.params;
      const w = fight(i, 1, 0);
      const at: number[] = [];
      for (let t = 0; t < 2500; t++) { step(w, []); at.push(w.hz[0]!); }
      expect(Math.min(...at)).toBeCloseTo(p.high! - (falls ? p.step! * 2 : 0), -2);
      expect(at.slice(1).some((v, k) => v > at[k]! + 1e-6)).toBe(falls);
      for (let k = 1; k < at.length; k++) expect(Math.abs(at[k]! - at[k - 1]!)).toBeLessThan(5);
    }
  });

  it('a gust moves somebody standing still', () => {
    const i = LEVELS.findIndex((l) => l.id === 'kaze');
    const w = fight(i, 3, 1);
    const x0 = w.players[0]!.x;
    let far = 0;
    for (let t = 0; t < 420; t++) { step(w, []); if (w.players[0]!.alive) far = Math.max(far, Math.abs(w.players[0]!.x - x0)); }
    expect(far).toBeGreaterThan(40);
  });
});
