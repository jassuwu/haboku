/** Whole matches over a bad network: is every event heard exactly once? */
import { expect } from 'vitest';
import type { MakeBot } from '../src/shared/bot/api.ts';
import type { Sim } from '../src/shared/sim/api.ts';
import { Ev, type SimEvent } from '../src/shared/types.ts';
import { makeWorldOfPain, restless, type LinkOpts } from './net.harness.ts';

/** Never played on a guess, so they must match the server one for one. */
const TRUTH_ONLY: number[] = [Ev.Death, Ev.Phase, Ev.Respawn, Ev.Drop, Ev.Telegraph, Ev.Splash, Ev.Clash];
const DEEDS: number[] = [Ev.Jump, Ev.Shoot, Ev.Swing, Ev.Land];

export const LINKS: [string, LinkOpts][] = [
  ['clean', { rtt: 60 }],
  ['jittery', { rtt: 140, jitter: 12 }],
  ['stalling', { rtt: 110, jitter: 5, stall: { every: 2900, for: 260 } }],
];

export async function checkOnce(parts: { sim: Sim; makeBot: MakeBot }, link: LinkOpts, ms: number): Promise<void> {
  const w = makeWorldOfPain({ seed: 21, ...parts });
  const a = await w.seat(w.player(link, { mode: 'create', settings: { target: 10 } }));
  a.drive = restless(a, 3);
  for (let i = 0; i < 3; i++) a.s.addBot(1);
  w.run(800);
  a.s.start();
  w.run(800);
  // Compare over a window, letting what is in flight at either end arrive.
  const { world } = [...w.hub.rooms.values()][0]!;
  a.heard.length = 0;
  const from = w.truth.length;
  const t0 = world.tick;
  w.run(ms);
  const t1 = world.tick;
  const real = w.truth.slice(from);
  w.run(1500);
  const inWindow = (x: SimEvent) => x.tick > t0 && x.tick <= t1;
  const heard = a.heard.filter(inWindow);

  expect(w.logs).toEqual([]);
  expect(real.filter((x) => x.t === Ev.Phase).length).toBeGreaterThan(0);
  for (const t of TRUTH_ONLY) {
    const keys = (l: SimEvent[]) => l.filter((x) => x.t === t && inWindow(x)).map((x) => [x.tick, x.a, x.b, x.k, x.v].join()).sort();
    expect(keys(heard), `event ${t}`).toEqual(keys(real));
  }
  const deeds = (l: SimEvent[], mine: boolean) => l.filter((x) => inWindow(x) && DEEDS.includes(x.t) && (x.a === a.s.slot) === mine).length;
  expect(deeds(heard, false)).toBe(deeds(real, false));
  // Mine are played on a guess, and a guess can be wrong (somebody hits me first), but not often.
  const [h, r] = [deeds(heard, true), deeds(real, true)];
  console.log(`mine: heard ${h}, real ${r}; others ${deeds(real, false)}`);
  expect(Math.abs(h - r)).toBeLessThanOrEqual(Math.max(4, r * 0.1));
}
