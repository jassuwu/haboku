import { describe, expect, it, vi } from 'vitest';
import { newTally, openingOn, playRound } from '../scripts/arena-round.ts';
import { makeBot } from '../src/shared/bot/index.ts';
import { navOf } from '../src/shared/bot/graph.ts';
import { LEVELS, levelIndex } from '../src/shared/levels/index.ts';
import { addPlayer, cloneWorld, createWorld, step } from '../src/shared/sim/index.ts';
import { Phase, type Input, type World } from '../src/shared/types.ts';

const stages = LEVELS.map((l, i) => ({ id: l.id, i, pool: l.pool })).filter((s) => s.pool === 'normal' || s.pool === 'final');

/** Everything that happened, boiled down to a number. */
function fingerprint(w: World, h: number): number {
  for (const p of w.players) h = (Math.imul(h ^ (p.x * 1000), 16777619) ^ (p.y * 1000) ^ (p.hp * 100) ^ p.weapon) | 0;
  return Math.imul(h ^ w.projectiles.length ^ w.rng, 16777619) | 0;
}

function play(level: number, seed: number, skills: number[], ticks: number, each?: () => void): number {
  const w = openingOn(level, seed, skills.length);
  const bots = skills.map((s, i) => makeBot(i, s, seed * 131 + i));
  const inputs: Input[] = [];
  let h = 2166136261 | 0;
  for (let t = 0; t < ticks; t++) {
    bots.forEach((b, i) => (inputs[i] = b.think(w)));
    step(w, inputs);
    h = fingerprint(w, h);
    each?.();
  }
  return h;
}

describe('bots', () => {
  it.each(stages)('finish rounds on $id', ({ i }) => {
    const t = newTally();
    for (let k = 0; k < 3; k++) playRound({ level: i, seed: 40 + k, skills: Array(2 + k * 2).fill(k) }, t);
    expect(t.errors).toEqual([]);
    expect(t.rounds).toBe(3);
    expect(t.endless).toBe(0);
    expect(t.nan).toBe(0);
    expect(Math.max(...t.len)).toBeLessThan(75 * 60);
  }, 30000);

  it('know every stage: spawns are on the map and most of it hangs together', () => {
    for (const s of stages) {
      const nav = navOf(LEVELS[s.i]);
      expect(nav.n, s.id).toBeGreaterThan(2);
      let links = 0;
      for (const r of nav.reach) links += r;
      expect(links / (nav.n * nav.n), s.id).toBeGreaterThan(0.3);
    }
  });

  it('do not stand about, and do not throw themselves off', () => {
    const t = newTally();
    for (let k = 0; k < stages.length * 2; k++) playRound({ level: stages[k % stages.length].i, seed: 300 + k, skills: [1, 1, 1, 1] }, t);
    // Parked for eight seconds in one spot.
    expect(t.stuck / t.rounds).toBeLessThan(0.12);
    expect(t.selfFall / t.rounds).toBeLessThan(0.25);
  }, 60000);

  it('get better with skill', () => {
    const duel = (a: number, b: number) => {
      const t = newTally();
      for (let k = 0; k < 120; k++) playRound({ level: stages[(k >> 1) % stages.length].i, seed: 700 + k, skills: k & 1 ? [a, b] : [b, a] }, t);
      return t.skillWins[a] / (t.skillWins[a] + t.skillWins[b]);
    };
    expect(duel(2, 1)).toBeGreaterThan(0.57);
    expect(duel(1, 0)).toBeGreaterThan(0.62);
    expect(duel(2, 0)).toBeGreaterThan(0.75);
  }, 60000);

  it('think the same thoughts about the same world, whoever else is thinking', async () => {
    // A second copy of the module has never seen any stage: knowing it already must not matter.
    vi.resetModules();
    const cold = (await import('../src/shared/bot/index.ts')).makeBot;
    for (const id of ['yama', 'mawaru', 'mizu', 'san']) {
      const level = levelIndex(id);
      const w = openingOn(level, 9, 4);
      const other = openingOn(level, 77, 3);
      const skills = [0, 1, 2, 1];
      const lead = skills.map((s, i) => makeBot(i, s, 100 + i));
      const again = skills.map((s, i) => makeBot(i, s, 100 + i));
      const fresh = skills.map((s, i) => cold(i, s, 100 + i));
      const guests = [0, 1, 2].map((i) => makeBot(i, 2, 5 + i));
      const inputs: Input[] = [];
      const theirs: Input[] = [];
      for (let t = 0; t < 1100; t++) {
        lead.forEach((b, i) => (inputs[i] = { ...b.think(w) }));
        guests.forEach((b, i) => (theirs[i] = b.think(other)));
        for (let i = 0; i < 4; i++) {
          const q = again[i].think(w);
          const c = fresh[i].think(w);
          if (q.buttons !== inputs[i].buttons || q.aim !== inputs[i].aim) throw new Error(`${id}: second thoughts at tick ${t}, slot ${i}`);
          if (c.buttons !== inputs[i].buttons || c.aim !== inputs[i].aim) throw new Error(`${id}: newcomers differ at tick ${t}, slot ${i}`);
        }
        step(w, inputs);
        step(other, theirs);
      }
    }
  }, 60000);

  it('replay whole matches exactly, next to another room', () => {
    for (const id of ['yama', 'mawaru', 'mizu', 'san']) {
      const level = levelIndex(id);
      const alone = play(level, 9, [0, 1, 2, 1], 1100);
      const other = openingOn(level, 77, 3);
      const guests = [0, 1, 2].map((i) => makeBot(i, 2, 5 + i));
      const inputs: Input[] = [];
      const crowded = play(level, 9, [0, 1, 2, 1], 1100, () => {
        guests.forEach((b, i) => (inputs[i] = b.think(other)));
        step(other, inputs);
      });
      expect(crowded, id).toBe(alone);
    }
  }, 60000);

  it('only look, never touch', () => {
    const w = openingOn(levelIndex('yama'), 3, 4);
    const bots = [0, 1, 2, 3].map((i) => makeBot(i, 2, i));
    const inputs: Input[] = [];
    for (let t = 0; t < 900; t++) {
      const before = t % 30 === 0 ? cloneWorld(w) : null;
      bots.forEach((b, i) => (inputs[i] = b.think(w)));
      if (before) expect(w).toEqual(before);
      step(w, inputs);
    }
  });

  it('live in the lobby and on the title card, through deaths and respawns', () => {
    for (const s of LEVELS.map((l, i) => ({ l, i })).filter(({ l }) => l.pool === 'lobby' || l.pool === 'title')) {
      const w = createWorld({ seed: 4, level: s.i });
      for (let i = 0; i < 5; i++) addPlayer(w, i);
      const bots = [0, 1, 2, 3, 4].map((i) => makeBot(i, i % 3, 60 + i));
      const inputs: Input[] = [];
      let moved = 0;
      let x = w.players[0].x;
      for (let t = 0; t < 60 * 60; t++) {
        bots.forEach((b, i) => (inputs[i] = b.think(w)));
        step(w, inputs);
        if (Math.abs(w.players[0].x - x) > 100) {
          moved++;
          x = w.players[0].x;
        }
      }
      expect(w.phase).toBe(Phase.Lobby);
      expect(moved, s.l.id).toBeGreaterThan(20);
      expect(w.players.reduce((a, p) => a + p.deaths, 0), s.l.id).toBeGreaterThan(3);
    }
  }, 30000);

  it('are cheap', () => {
    const t = newTally();
    for (let k = 0; k < stages.length; k++) playRound({ level: stages[k].i, seed: 20 + k, skills: [1, 1, 1, 1, 1] }, t);
    // Budget is 50 us each; the slack is for a busy machine.
    expect((t.thinkMs * 1000) / t.thinks).toBeLessThan(50);
  }, 60000);
});
