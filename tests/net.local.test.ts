import { describe, expect, it } from 'vitest';
import { LocalSession } from '../src/client/net/local.ts';
import { makeBot } from '../src/shared/bot/index.ts';
import { LEVELS } from '../src/shared/levels/index.ts';
import * as sim from '../src/shared/sim/index.ts';
import { Btn, Ev, Phase, type SimEvent } from '../src/shared/types.ts';
import { fakeBot, fakeSim } from './net.fake.ts';
import type { LocalOpts } from '../src/client/net/api.ts';

function play(o: LocalOpts, parts = { sim: fakeSim, makeBot: fakeBot }) {
  let t = 0;
  const s = new LocalSession({ ...parts, now: () => t }, o);
  const heard: SimEvent[] = [];
  return {
    s, heard,
    run(ms: number, each?: () => void, step = 1000 / 60) {
      for (const end = t + ms; t < end; ) {
        t += step;
        each?.();
        s.update(t);
        heard.push(...s.takeEvents());
      }
    },
    skip: (ms: number) => void (t += ms),
  };
}
const me = { name: 'Me', seal: 2 };

describe('local play', { timeout: 60_000 }, () => {
  it('practice goes straight into a match and keeps going', () => {
    const { s, run, heard } = play({ profile: me, bots: [{ skill: 0 }, { skill: 2 }], autostart: true, target: 3, seed: 4 });
    expect(s.slot).toBe(0);
    expect(s.room.members.map((m) => [m.name === 'Me', m.bot, m.skill])).toEqual([[true, false, 0], [false, true, 0], [false, true, 2]]);
    run(50);
    expect(s.view.phase).toBe(Phase.Intro);
    run(30_000);
    const phases = heard.filter((e) => e.t === Ev.Phase);
    expect(phases.length).toBeGreaterThan(5);
    expect(new Set(phases.map((e) => e.tick)).size).toBe(phases.length);
  });

  it('has a lobby you can change your mind in', () => {
    const { s, run } = play({ profile: me, bots: [] });
    let told = 0;
    s.on('room', () => told++);
    s.addBot(1);
    s.setSettings({ target: 7 });
    s.setProfile({ name: 'Other', seal: 5 });
    expect(told).toBe(3);
    expect(s.room.settings.target).toBe(7);
    expect(s.room.members[0]!.name).toBe('Other');
    s.kick(1);
    expect(s.room.members).toHaveLength(1);
    s.addBot(1);
    s.start();
    run(100);
    expect(s.view.phase).toBe(Phase.Intro);
  });

  it('answers a tap on the very next tick, at any frame rate', () => {
    for (const step of [1000 / 30, 1000 / 60, 1000 / 240]) {
      const { s, run, heard } = play({ profile: me, bots: [] });
      run(500, undefined, step);
      s.setInput(Btn.Jump, 0);
      s.setInput(0, 0);
      run(40, undefined, step);
      expect(heard.filter((e) => e.t === Ev.Jump)).toHaveLength(1);
    }
  });

  it('pauses while hidden instead of catching up', () => {
    const { s, run, skip } = play({ profile: me, bots: [{ skill: 1 }], autostart: true });
    run(200);
    const before = s.view.tick;
    skip(600_000);
    run(20);
    expect(s.view.tick - before).toBeLessThan(12);
  });

  it('attract mode stays on the title stage, round after round', () => {
    const level = LEVELS.findIndex((l) => l.pool === 'title');
    expect(level).toBeGreaterThanOrEqual(0);
    const { s, run } = play({ profile: null, bots: [{ skill: 1 }, { skill: 2 }], level, autostart: true, target: 99, seed: 3 }, { sim, makeBot });
    expect(s.slot).toBe(-1);
    const seen = new Set<string>();
    const rounds = new Set<number>();
    run(75_000, () => {
      seen.add(`${s.view.level}`);
      rounds.add(s.view.round);
    });
    expect([...seen]).toEqual([String(level)]);
    expect(rounds.size).toBeGreaterThan(1);
  });
});
