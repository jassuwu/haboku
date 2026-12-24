/** Measures what the player would feel: corrections, late inputs, visible hops. */
import type { MakeBot } from '../src/shared/bot/api.ts';
import type { Sim } from '../src/shared/sim/api.ts';
import { makeWorldOfPain, restless, type LinkOpts } from './net.harness.ts';

export const pct = (a: readonly number[], p: number): number => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0;

export interface Accuracy {
  /** Corrections to the local fighter, one per snapshot, world units. */
  median: number;
  p95: number;
  max: number;
  /** Share of corrections bigger than a scarf's width. */
  noticed: number;
  /** Share of server ticks that had to do without this player's input. */
  late: number;
  lead: number;
  /** Furthest the drawn local fighter moved in one frame beyond what its speed explains. */
  hop: number;
  bytesPerSnapshot: number;
  /** Share of the time the fighter was alive, i.e. how much the numbers above are worth. */
  alive: number;
}

export async function measure(parts: { sim: Sim; makeBot: MakeBot }, link: LinkOpts, ms: number, o: { bots?: number; match?: boolean; fps?: number } = {}): Promise<Accuracy> {
  const w = makeWorldOfPain({ seed: 5, ...parts });
  const a = await w.seat(w.player(link, { mode: 'create', name: 'A', settings: { target: 10 } }, o.fps ?? 60));
  const b = await w.seat(w.player({ rtt: 60, jitter: 3 }, { mode: 'join', code: a.s.room.code, name: 'B' }));
  a.drive = restless(a, 1);
  b.drive = restless(b, 2);
  if (o.match) {
    // Somebody who can actually fight, deciding from what the client shows.
    for (const [p, seed] of [[a, 11], [b, 12]] as const) {
      const brain = parts.makeBot(p.s.slot, 2, seed);
      p.drive = () => {
        const i = brain.think(p.s.view);
        p.s.setInput(i.buttons, i.aim);
      };
    }
  }
  for (let i = 0; i < (o.bots ?? 0); i++) a.s.addBot(1);
  w.run(1500);
  if (o.match) a.s.start();
  w.run(2500);
  const room = [...w.hub.rooms.values()][0]!;
  const errors: number[] = [];
  const leads: number[] = [];
  let hop = 0;
  let frames = 0;
  let last: { x: number; y: number; t: number; key: string } | null = null;
  a.onFrame = (t) => {
    const v = a.s.view;
    frames++;
    const p = v.players[a.s.slot]!;
    const key = [p.alive, v.round, p.deaths].join();
    if (p.alive && last && last.key === key) {
      // Nothing in the game runs faster than ~2600 units/s, tumbling included.
      const far = Math.hypot(p.x - last.x, p.y - last.y) - (2600 * (t - last.t)) / 1000;
      // A correction past the view's SNAP is a teleport on purpose: a big blow heard about too late.
      if (a.s.stats.error < 250) hop = Math.max(hop, far);
    }
    last = { x: p.x, y: p.y, t, key };
    if (!p.alive) return;
    errors.push(a.s.stats.error);
    leads.push(a.s.stats.lead);
  };
  let missing = 0;
  let ticks = 0;
  // B's link is good, so count only what A costs.
  const before = { ...room.inputStats };
  const sent = { ...room.sent };
  w.run(ms);
  missing = room.inputStats.missing - before.missing;
  ticks = (room.inputStats.punctual - before.punctual + missing) / 2;
  return {
    median: pct(errors, 0.5),
    p95: pct(errors, 0.95),
    max: pct(errors, 1),
    noticed: errors.filter((e) => e > 12).length / Math.max(1, errors.length),
    late: missing / ticks,
    lead: pct(leads, 0.5),
    hop,
    bytesPerSnapshot: (room.sent.bytes - sent.bytes) / (room.sent.snapshots - sent.snapshots),
    alive: errors.length / Math.max(1, frames),
  };
}

export const show = (name: string, r: Accuracy): void =>
  console.log(
    `${name}: error median ${r.median.toFixed(2)} p95 ${r.p95.toFixed(1)} max ${r.max.toFixed(0)}, over 12u ${(r.noticed * 100).toFixed(1)}% | late ${(r.late * 100).toFixed(2)}% | lead ${r.lead} | hop ${r.hop.toFixed(0)} | ${r.bytesPerSnapshot.toFixed(0)} B | alive ${(r.alive * 100).toFixed(0)}%`,
  );

export const NETWORKS: [string, LinkOpts][] = [
  ['40 ms', { rtt: 40, jitter: 2 }],
  ['120 ms', { rtt: 120, jitter: 6 }],
  ['200 ms', { rtt: 200, jitter: 10 }],
  ['120 ms with stalls', { rtt: 120, jitter: 6, stall: { every: 3700, for: 220 } }],
];
