import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/shared/levels/index.ts';
import { addPlayer, cloneWorld, copyWorld, createWorld, removePlayer, startMatch, step, toLobby } from '../src/shared/sim/index.ts';
import { kill } from '../src/shared/sim/combat.ts';
import { INTRO_TICKS, RESPAWN_TICKS, ROUND_END_TICKS, SUDDEN_DEATH, SUDDEN_LENGTH } from '../src/shared/sim/tuning.ts';
import { Ev, HitKind, Phase, type SimEvent, type World } from '../src/shared/types.ts';
import { masher, run } from './sim.helpers.ts';

function match(n: number, target = 3, seed = 5): World {
  const w = createWorld({ seed, target });
  for (let i = 0; i < n; i++) addPlayer(w, i);
  startMatch(w);
  return w;
}
const until = (w: World, phase: number, max = 6000): SimEvent[] => {
  const all: SimEvent[] = [];
  for (let i = 0; i < max && w.phase !== phase; i++) all.push(...run(w, 1));
  expect(w.phase).toBe(phase);
  return all;
};

describe('a match', () => {
  it('starts in a playable lobby where the dead come back', () => {
    const w = createWorld({ seed: 1 });
    expect(LEVELS[w.level]!.pool).toBe('lobby');
    addPlayer(w, 2);
    expect(w.players[2]).toMatchObject({ active: 1, alive: 1, hp: 100 });
    kill(w, undefined, 2, HitKind.Fall, -1);
    expect(w.players[2]!.alive).toBe(0);
    const ev = run(w, RESPAWN_TICKS + 3);
    expect(w.players[2]!.alive).toBe(1);
    expect(ev.some((e) => e.t === Ev.Respawn && e.b === 2)).toBe(true);
    expect(w.phase).toBe(Phase.Lobby);
  });

  it('writes the stage, fights, ends, and moves to another stage', () => {
    const w = match(3);
    expect(w.phase).toBe(Phase.Intro);
    expect(w.round).toBe(1);
    const first = w.level;
    expect(LEVELS[first]!.pool).toBe('normal');
    const xs = w.players.map((p) => p.x);
    const ev = run(w, INTRO_TICKS, () => [{ buttons: 2, aim: 0 }]);
    expect(ev.filter((e) => e.t === Ev.Phase).map((e) => e.k)).toEqual([Phase.Intro]);
    expect(w.phase).toBe(Phase.Fight);
    expect(w.levelT).toBe(0);
    w.players.forEach((p, i) => p.active && expect(p.x).toBe(xs[i]));
    expect(run(w, 1).find((e) => e.t === Ev.Phase)?.k).toBe(Phase.Fight);

    kill(w, undefined, 0, HitKind.Slash, 2);
    run(w, 30);
    expect(w.phase).toBe(Phase.Fight);
    kill(w, undefined, 1, HitKind.Slash, 2);
    run(w, 10);
    expect(w.phase).toBe(Phase.RoundEnd);
    expect(w.winner).toBe(2);
    expect(w.players[2]!.wins).toBe(1);
    expect(w.ts).toBeCloseTo(0.2);
    run(w, ROUND_END_TICKS - 12);
    expect(w.ts).toBe(1);
    run(w, 12);
    expect(w.phase).toBe(Phase.Intro);
    expect(w.round).toBe(2);
    expect(w.level).not.toBe(first);
    expect(w.players.filter((p) => p.alive)).toHaveLength(3);
  });

  it('calls a trade a draw', () => {
    const w = match(2);
    until(w, Phase.Fight);
    kill(w, undefined, 0, HitKind.Blast, 1);
    run(w, 3);
    kill(w, undefined, 1, HitKind.Blast, 0);
    run(w, 2);
    expect(w.phase).toBe(Phase.RoundEnd);
    expect(w.winner).toBe(-1);
    expect(w.players[0]!.wins + w.players[1]!.wins).toBe(0);
  });

  it('plays a final stage on match point and then stops', () => {
    const w = match(2, 2);
    until(w, Phase.Fight);
    kill(w, undefined, 1, HitKind.Slash, 0);
    until(w, Phase.RoundEnd);
    until(w, Phase.Intro);
    if (LEVELS.some((l) => l.pool === 'final')) expect(LEVELS[w.level]!.pool).toBe('final');
    until(w, Phase.Fight);
    kill(w, undefined, 1, HitKind.Slash, 0);
    until(w, Phase.RoundEnd);
    const ev = until(w, Phase.MatchEnd);
    ev.push(...run(w, 1));
    expect(ev.filter((e) => e.t === Ev.Phase).at(-1)).toMatchObject({ k: Phase.MatchEnd, a: 0 });
    run(w, 600);
    expect(w.phase).toBe(Phase.MatchEnd);
    toLobby(w);
    expect(w.phase).toBe(Phase.Lobby);
    expect(w.players[0]).toMatchObject({ wins: 0, alive: 1 });
  });

  it('never repeats a stage back to back', () => {
    const w = match(2, 99);
    let last = -1;
    for (let r = 0; r < 25; r++) {
      expect(w.level).not.toBe(last);
      last = w.level;
      until(w, Phase.Fight);
      kill(w, undefined, r % 2, HitKind.Slash, 1 - (r % 2));
      until(w, Phase.RoundEnd);
      until(w, Phase.Intro);
    }
  });

  it('lets the ink dry: nobody can hide on the stage for ever', () => {
    const w = match(2);
    until(w, Phase.Fight);
    for (const p of w.players) p.inv = 1e9;
    let ticks = 0;
    let before = 0;
    while (w.phase === Phase.Fight && ticks < SUDDEN_DEATH + SUDDEN_LENGTH + 600) {
      const ev = run(w, 1);
      if (w.levelT < SUDDEN_DEATH) before += ev.filter((e) => e.t === Ev.Break).length;
      w.hz.fill(0);
      ticks++;
    }
    expect(w.phase).toBe(Phase.RoundEnd);
    expect(before).toBe(0);
  });

  it('joiners wait, leavers do not block the round', () => {
    const w = match(3);
    until(w, Phase.Fight);
    addPlayer(w, 4);
    expect(w.players[4]).toMatchObject({ active: 1, alive: 0 });
    removePlayer(w, 0);
    removePlayer(w, 1);
    run(w, 10);
    expect(w.phase).toBe(Phase.RoundEnd);
    expect(w.winner).toBe(2);
    until(w, Phase.Intro);
    expect(w.players[4]!.alive).toBe(1);
  });

  it('drops the first talisman early and keeps them coming', () => {
    const w = match(4);
    until(w, Phase.Fight);
    for (const p of w.players) p.inv = 1e9;
    const at: number[] = [];
    run(w, 1200, [], (t, ev) => ev.some((e) => e.t === Ev.Drop) && at.push(t));
    expect(at[0]).toBeGreaterThan(60);
    expect(at[0]).toBeLessThan(120);
    expect(at.length).toBeGreaterThan(3);
  });
});

describe('determinism', () => {
  const same = (a: World, b: World) => expect(b).toEqual(a);

  it('replays identically from a clone, on every stage', () => {
    for (let level = 0; level < LEVELS.length; level++) {
      const w = createWorld({ seed: level + 1, level });
      for (let i = 0; i < 6; i++) addPlayer(w, i);
      const m = w.players.map((_, i) => masher(level * 7 + i));
      const tape: { buttons: number; aim: number }[][] = [];
      run(w, 200, () => m.map((f) => f()));
      const c = cloneWorld(w);
      const evA: SimEvent[] = [];
      const evB: SimEvent[] = [];
      for (let t = 0; t < 300; t++) {
        const inp = m.map((f) => f());
        tape.push(inp);
        step(w, inp, evA);
      }
      for (const inp of tape) step(c, inp, evB);
      same(w, c);
      expect(evB).toEqual(evA);
    }
  });

  it('is not disturbed by other worlds, rewinding, or missing listeners', () => {
    const w = match(6);
    const other = match(6, 3, 77);
    const m = w.players.map((_, i) => masher(i + 900));
    run(w, 260, () => m.map((f) => f()));
    const back = cloneWorld(w);
    const scratch = cloneWorld(other);
    const tape = Array.from({ length: 240 }, () => m.map((f) => f()));
    for (const inp of tape) step(w, inp, []);
    // Interleaved with a different world, and rewound halfway through.
    for (let i = 0; i < 120; i++) {
      step(scratch, tape[i]!);
      step(other, tape[i]!);
    }
    copyWorld(scratch, back);
    for (let i = 0; i < 120; i++) {
      step(scratch, tape[i]!);
      if (i % 3 === 0) step(other, tape[i]!);
    }
    const mid = cloneWorld(scratch);
    for (let i = 120; i < 150; i++) step(scratch, tape[i]!);
    copyWorld(scratch, mid);
    for (let i = 120; i < 240; i++) step(scratch, tape[i]!);
    same(w, scratch);
  });

  it('copies every field there is', () => {
    const w = match(4);
    const m = w.players.map((_, i) => masher(i + 5));
    run(w, 700, () => m.map((f) => f()));
    let n = 1;
    const scramble = (o: object) => {
      for (const k of Object.keys(o)) if (typeof (o as Record<string, unknown>)[k] === 'number') (o as Record<string, number>)[k] = n++ + 0.5;
    };
    scramble(w);
    for (const p of w.players) scramble(p);
    w.projectiles = [0, 1].map(() => ({ id: 0, kind: 0, owner: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, age: 0, a: 0, b: 0, hit: 0, stuck: 0 }));
    w.pickups = [0].map(() => ({ id: 0, weapon: 0, ammo: 0, x: 0, y: 0, vx: 0, vy: 0, rot: 0, onGround: 0, life: 0 }));
    w.paint = [0].map(() => ({ id: 0, owner: 0, x1: 0, y1: 0, x2: 0, y2: 0, r: 0, life: 0 }));
    const target = cloneWorld(w);
    for (const l of [w.projectiles, w.pickups, w.paint]) for (const o of l) scramble(o);
    w.hz = w.hz.map((_, i) => i + 0.25);
    copyWorld(target, w);
    expect(target).toEqual(w);
    expect(cloneWorld(w)).toEqual(w);
    expect(target.players[0]).not.toBe(w.players[0]);
    expect(target.projectiles[0]).not.toBe(w.projectiles[0]);
  });
});
