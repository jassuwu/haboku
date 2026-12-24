import { describe, expect, it } from 'vitest';
import { Btn, Ev, Phase } from '../src/shared/types.ts';
import { measure, NETWORKS, show } from './net.accuracy.ts';
import { fakeBot, fakeSim } from './net.fake.ts';
import { count, makeWorldOfPain, restless } from './net.harness.ts';

const parts = { sim: fakeSim, makeBot: fakeBot };

describe('prediction, tiny sim', { timeout: 60_000 }, () => {
  it.each(NETWORKS)('%s', async (name, link) => {
    const r = await measure(parts, link, 25_000);
    show(name, r);
    expect(r.median).toBeLessThan(0.05);
    expect(r.late).toBeLessThan(link.stall ? 0.08 : 0.02);
    // A correction may never show more than about a third of itself in one frame.
    expect(r.hop).toBeLessThan(Math.max(5, r.max * 0.35));
  });

  it.each([30, 144])('works at %i fps', async (fps) => {
    const r = await measure(parts, { rtt: 90, jitter: 5 }, 15_000, { fps });
    show(fps + ' fps', r);
    expect(r.median).toBeLessThan(0.05);
    expect(r.late).toBeLessThan(0.03);
  });
});

describe('session', { timeout: 60_000 }, () => {
  it('every tap becomes exactly one press on the server, however short', async () => {
    for (const fps of [30, 60, 240]) {
      const w = makeWorldOfPain({ seed: 3, ...parts });
      const a = await w.seat(w.player({ rtt: 100, jitter: 8, stall: { every: 2500, for: 200 } }, { mode: 'create' }, fps));
      w.run(1000);
      let was = 0;
      let presses = 0;
      w.hooks.onServerStep = (x) => {
        const b = x.players[0]!.buttons;
        if (b & Btn.Throw && !(was & Btn.Throw)) presses++;
        was = b;
      };
      // Two frames down out of every fourteen or so: 8 ms taps at 240 fps.
      let n = 0;
      let taps = 0;
      const gap = Math.max(4, Math.round(fps / 6));
      a.drive = () => {
        const down = taps <= 60 && n % gap < Math.max(1, fps / 60);
        if (down && n % gap === 0) taps++;
        a.s.setInput(down && taps <= 60 ? Btn.Throw : 0, 0);
        n++;
      };
      w.run(16_000);
      expect(presses, fps + ' fps').toBe(60);
    }
  });

  it('comes back from a hidden tab at once, without fast-forward or old noise', async () => {
    const w = makeWorldOfPain({ seed: 4, ...parts });
    const a = await w.seat(w.player({ rtt: 80, jitter: 4 }, { mode: 'create' }));
    for (let i = 0; i < 3; i++) a.s.addBot(1);
    w.run(1000);
    a.s.start();
    w.run(2000);
    const room = [...w.hub.rooms.values()][0]!;
    a.drive = () => a.s.setInput(Btn.Right, 0);
    w.run(500);
    a.s.release();
    a.hidden = true;
    w.run(120);
    expect(room.world.players[0]!.buttons).toBe(0);
    w.run(180_000);
    a.heard.length = 0;
    a.hidden = false;
    let first = -1;
    a.onFrame = () => {
      if (first < 0) first = Math.abs(a.s.stats.lead);
    };
    w.run(50);
    expect(first).toBeLessThan(20);
    expect(a.heard.length).toBeLessThan(30);
    expect(a.s.view.round).toBe(room.world.round);
    w.run(1000);
    expect(a.s.stats.lead).toBeLessThan(15);
    expect(a.s.stats.lead).toBeGreaterThan(3);
  });

  it('reconnects into the same seat, and gives up for good when the room is gone', async () => {
    const w = makeWorldOfPain({ seed: 6, ...parts });
    const a = await w.seat(w.player({ rtt: 80 }, { mode: 'create' }));
    const b = await w.seat(w.player({ rtt: 80 }, { mode: 'join', code: a.s.room.code }));
    const log: string[] = [];
    b.s.on('reconnecting', (e) => log.push('try' + e.attempt));
    b.s.on('reconnected', () => log.push('back'));
    b.s.on('closed', (e) => log.push('closed: ' + e.reason));
    b.drive = restless(b, 2);
    w.run(2000);
    b.offline = true;
    b.cut();
    w.run(2500);
    expect(log.at(-1)).toMatch(/^try/);
    b.offline = false;
    w.run(4000);
    expect(log.at(-1)).toBe('back');
    expect(b.s.slot).toBe(1);
    const errors: number[] = [];
    b.onFrame = () => errors.push(b.s.stats.error);
    w.run(3000);
    expect(errors.sort((x, y) => x - y)[errors.length >> 1]).toBeLessThan(0.1);

    b.offline = true;
    b.cut();
    w.run(40_000);
    expect(log.at(-1)).toMatch(/^closed: /);
    const n = log.length;
    w.run(20_000);
    expect(log).toHaveLength(n);
  });

  it('rejects with something a player can read', async () => {
    const w = makeWorldOfPain({ seed: 7, ...parts });
    await expect(w.seat(w.player({ rtt: 50 }, { mode: 'join', code: 'KXRT' }))).rejects.toThrow(/No room with that code/);
    const p = w.player({ rtt: 50 }, { mode: 'create' });
    p.offline = true;
    await expect(w.seat(p)).rejects.toThrow(/Cannot reach the server/);
  });

  it('never shows a stage the server did not pick, nor a death it did not confirm', async () => {
    const w = makeWorldOfPain({ seed: 8, ...parts });
    const a = await w.seat(w.player({ rtt: 160, jitter: 10 }, { mode: 'create', settings: { target: 10 } }));
    for (let i = 0; i < 3; i++) a.s.addBot(1);
    a.drive = restless(a, 9);
    w.run(1000);
    a.s.start();
    const stages = new Set<string>();
    w.hooks.onServerStep = (x) => void stages.add(`${x.round}:${x.level}`);
    const shown = new Set<string>();
    let deaths = 0;
    let alive = new Array<number>(6).fill(0);
    a.onFrame = () => {
      const v = a.s.view;
      if (v.phase !== Phase.Lobby) shown.add(`${v.round}:${v.level}`);
      const now = v.players.map((p) => p.alive);
      now.forEach((x, i) => (deaths += alive[i] && !x && v.players[i]!.active ? 1 : 0));
      alive = now;
    };
    w.run(40_000);
    for (const s of shown) expect(stages).toContain(s);
    expect(shown.size).toBeGreaterThan(3);
    // Each death is seen once: no flicker from guesses taken back.
    expect(Math.abs(deaths - count(a.heard, Ev.Death))).toBeLessThanOrEqual(1);
  });
});
