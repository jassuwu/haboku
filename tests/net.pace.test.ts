/** The dead do not wait: with every person out of the round, the bots fight on faster. */
import { describe, expect, it } from 'vitest';
import { LocalSession } from '../src/client/net/local.ts';
import { makeBot } from '../src/shared/bot/index.ts';
import * as sim from '../src/shared/sim/index.ts';
import { kill } from '../src/shared/sim/combat.ts';
import { HitKind, Phase, type World } from '../src/shared/types.ts';
import { makeWorldOfPain, type Player } from './net.harness.ts';
import { arena, FLOOR, makeLevel, put, run as steps } from './sim.helpers.ts';

const FAST = 29 / 16;

describe('the sim', () => {
  it('keeps the pace it is given during a fight, and only then', () => {
    const w = arena(makeLevel([FLOOR]), 3);
    w.players.forEach((p, i) => p.active && put(p, 400 + i * 400, 782));
    w.ts = FAST;
    const from = w.levelT;
    steps(w, 100);
    expect(w.ts).toBe(FAST);
    expect(w.levelT - from).toBe(100 * FAST);
    kill(w, undefined, 0, HitKind.Slash, 1);
    kill(w, undefined, 2, HitKind.Slash, 1);
    steps(w, 10);
    expect(w.phase).toBe(Phase.RoundEnd);
    expect(w.ts).toBeLessThan(0.3);
    let top = 0;
    for (let i = 0; i < 600 && w.phase !== Phase.Fight; i++) {
      steps(w, 1);
      top = Math.max(top, w.ts);
    }
    expect(w.phase).toBe(Phase.Fight);
    expect(top).toBe(1);
    expect(w.ts).toBe(1);
  });
});

describe('online', { timeout: 60_000 }, () => {
  async function room(people: number, bots: number) {
    const w = makeWorldOfPain({ seed: 9, sim, makeBot });
    const all: Player[] = [await w.seat(w.player({ rtt: 80, jitter: 4 }, { mode: 'create', name: 'A', settings: { target: 10 } }))];
    for (let i = 1; i < people; i++) all.push(await w.seat(w.player({ rtt: 80, jitter: 4 }, { mode: 'join', code: all[0]!.s.room.code })));
    for (let i = 0; i < bots; i++) all[0]!.s.addBot(1);
    w.run(500);
    all[0]!.s.start();
    const r = [...w.hub.rooms.values()][0]!;
    // Bots that cannot be hurt, so the fight lasts as long as the test needs it to.
    w.hooks.onServerStep = (x: World) => {
      if (x.phase === Phase.Fight) for (const p of x.players) if (p.slot >= people && p.alive) p.inv = 30;
    };
    for (let i = 0; i < 200 && r.world.phase !== Phase.Fight; i++) w.run(50);
    w.run(200);
    expect(r.world.phase).toBe(Phase.Fight);
    return { ...w, all, r };
  }

  it('hurries only when the last person is out, and clients follow exactly', async () => {
    const { all, r, run, hooks } = await room(2, 3);
    const w = r.world;
    expect(w.ts).toBe(1);
    kill(w, undefined, 0, HitKind.Fall, -1);
    run(300);
    expect(w.ts).toBe(1);
    expect(all[0]!.s.view.ts).toBe(1);
    kill(w, undefined, 1, HitKind.Fall, -1);
    run(40);
    expect(w.ts).toBe(FAST);

    // From here on both ends run at the same speed: the drawn stage clock moves evenly, FAST ticks per tick.
    run(400);
    const a = all[0]!;
    let last: { t: number; levelT: number } | null = null;
    let worst = 0;
    let frames = 0;
    a.onFrame = (t) => {
      const v = a.s.view;
      if (last) worst = Math.max(worst, Math.abs(v.levelT - last.levelT - ((t - last.t) * 60 * FAST) / 1000));
      last = { t, levelT: v.levelT };
      frames++;
      expect(v.ts).toBe(FAST);
      expect(v.phase).toBe(Phase.Fight);
    };
    run(2000);
    expect(frames).toBeGreaterThan(100);
    // The clock may drift by a sliver of a tick per frame to follow the server, as at any other speed.
    expect(worst).toBeLessThan(0.35);
    a.onFrame = null;

    // One bot left: the last blow, the slow motion and the next round all run as they always did.
    hooks.onServerStep = null;
    kill(w, undefined, 2, HitKind.Slash, 4);
    run(17);
    expect(w.ts).toBe(FAST);
    kill(w, undefined, 3, HitKind.Slash, 4);
    const seen = new Set<number>();
    hooks.onServerStep = (x) => void (x.phase === Phase.RoundEnd && seen.add(x.ts));
    run(3000);
    expect(Math.max(...seen)).toBeLessThanOrEqual(1);
    expect(Math.min(...seen)).toBeCloseTo(0.2);
    for (let i = 0; i < 100 && w.phase !== Phase.Fight; i++) run(50);
    run(300);
    expect(w).toMatchObject({ phase: Phase.Fight, round: 2, ts: 1 });
    for (const p of all) expect(p.s.view).toMatchObject({ phase: Phase.Fight, round: 2, ts: 1 });
  });

  it('counts a latecomer as somebody waiting, and stops hurrying when no person is left to wait', async () => {
    const { all, r, run, seat, player } = await room(1, 3);
    kill(r.world, undefined, 0, HitKind.Fall, -1);
    run(100);
    expect(r.world.ts).toBe(FAST);
    const b = await seat(player({ rtt: 40 }, { mode: 'join', code: all[0]!.s.room.code }));
    expect(r.world.ts).toBe(FAST);
    all[0]!.s.leave();
    run(200);
    expect(r.world.ts).toBe(FAST);
    expect(b.s.view.ts).toBe(FAST);
  });
});

describe('in this tab', { timeout: 60_000 }, () => {
  /** Plays on until the test has seen enough. */
  function watch(profile: { name: string; seal: number } | null, seed: number, ms: number) {
    let t = 0;
    const s = new LocalSession({ sim, makeBot, now: () => t }, { profile, bots: [{ skill: 1 }, { skill: 1 }, { skill: 1 }], autostart: true, target: 10, seed });
    const seen: { phase: number; ts: number; me: number; standing: number }[] = [];
    while (t < ms) {
      t += 1000 / 60;
      s.update(t);
      const v = s.view;
      seen.push({ phase: v.phase, ts: v.ts, me: s.slot < 0 ? 1 : v.players[s.slot]!.alive, standing: v.players.filter((p) => p.active && p.alive).length });
    }
    return seen;
  }
  it('practice hurries while I am out and never otherwise', () => {
    const seen = watch({ name: 'Me', seal: 1 }, 6, 60_000);
    const fight = seen.filter((x) => x.phase === Phase.Fight);
    const waiting = fight.filter((x) => !x.me && x.standing > 1);
    expect(waiting.length).toBeGreaterThan(60);
    expect(new Set(waiting.map((x) => x.ts))).toEqual(new Set([FAST]));
    expect(new Set(fight.filter((x) => x.me).map((x) => x.ts))).toEqual(new Set([1]));
    expect(Math.max(...seen.filter((x) => x.phase !== Phase.Fight).map((x) => x.ts))).toBe(1);
  });
  it('the fight behind the title keeps its own time', () => {
    const seen = watch(null, 6, 40_000);
    expect(seen.some((x) => x.standing < 4)).toBe(true);
    expect(Math.max(...seen.map((x) => x.ts))).toBe(1);
  });
});
