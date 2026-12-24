import { describe, expect, it } from 'vitest';
import { makeBot } from '../src/shared/bot/index.ts';
import { makeRng } from '../src/shared/rng.ts';
import * as sim from '../src/shared/sim/index.ts';
import type { SimEvent, World } from '../src/shared/types.ts';
import { Reader, Writer } from '../src/shared/net/bytes.ts';
import { feedEdges, makeEdges, takeEdges } from '../src/shared/net/edges.ts';
import { makeBatch, readEvents, readHead, readInputs, writeEvents, writeHead, writeInputs, type FrameEvent, type SnapshotHead } from '../src/shared/net/protocol.ts';
import { angleFromWire, angleToWire, gridAngle, PAINT_FIELDS, PICKUP_FIELDS, PLAYER_FIELDS, PROJECTILE_FIELDS, SnapshotDecoder, SnapshotEncoder, WORLD_FIELDS } from '../src/shared/net/snapshot.ts';

const TAU = Math.PI * 2;
const angleGap = (a: number, b: number) => Math.abs(a - b - TAU * Math.round((a - b) / TAU));

/** Every field within its grid step; `slack` for the coarsest one. */
function expectClose(got: World, want: World) {
  const near = (a: number, b: number, eps: number, what: string) => {
    if (!(Math.abs(a - b) <= eps)) throw new Error(`${what}: ${a} vs ${b}`);
  };
  for (const [k, s] of WORLD_FIELDS) near(got[k] as number, want[k] as number, 0.51 / s, k);
  for (let i = 0; i < 6; i++) {
    for (const [k, s] of PLAYER_FIELDS) {
      const a = got.players[i]![k];
      const b = want.players[i]![k];
      if (k === 'aim') near(angleGap(a, b), 0, 1e-4, 'aim');
      else near(a, b, 0.51 / s, `player ${i} ${k}`);
    }
  }
  const lists = [
    ['projectiles', PROJECTILE_FIELDS],
    ['pickups', PICKUP_FIELDS],
    ['paint', PAINT_FIELDS],
  ] as const;
  for (const [name, fields] of lists) {
    expect(got[name].map((x) => x.id)).toEqual(want[name].map((x) => x.id));
    want[name].forEach((x, i) => {
      for (const [k, s] of fields as readonly (readonly [string, number, number])[]) near((got[name][i] as never)[k], (x as never)[k], 0.51 / s, `${name} ${k}`);
    });
  }
  expect([...got.chunks]).toEqual([...want.chunks]);
  expect(got.hz.length).toBe(want.hz.length);
  want.hz.forEach((v, i) => near(got.hz[i]!, v, 0.51 / 1024, 'hz' + i));
}

function randomWorld(rng: () => number, base: World): World {
  const w = structuredClone(base);
  const f = (n: number) => (rng() * 2 - 1) * n;
  const i = (n: number) => Math.floor(rng() * n);
  if (rng() < 0.9) w.tick += 2;
  w.rng = (rng() * 2 ** 32) | 0;
  w.phase = i(5);
  w.phaseT = rng() < 0.5 ? i(4000) : rng() * 4000;
  w.ts = rng();
  w.levelT = rng() * 9000;
  w.round = i(30);
  w.winner = i(7) - 1;
  w.dropIn = rng() * 300;
  w.nextId += i(20);
  w.hz = Array.from({ length: 8 }, () => f(3000));
  if (rng() < 0.1) w.chunks = new Uint8Array(i(255));
  for (let k = 0, n = i(60); k < n && w.chunks.length; k++) w.chunks[i(w.chunks.length)] = i(256);
  for (const p of w.players) {
    if (rng() < 0.3) continue;
    for (const [k, s] of PLAYER_FIELDS) {
      if (rng() < 0.5) p[k] = k === 'aim' ? f(12) : s === 1 ? i(9) - 1 : f(k === 'x' || k === 'y' ? 4000 : 300);
    }
  }
  const churn = <T extends { id: number }>(list: T[], fields: readonly (readonly [string, number, number])[]) => {
    for (let k = list.length - 1; k >= 0; k--) if (rng() < 0.15) list.splice(k, 1);
    for (let k = i(5); k > 0; k--) list.splice(i(list.length + 1), 0, { id: w.nextId++ } as T);
    for (const x of list) for (const [k, s] of fields) if ((x as never)[k] === undefined || rng() < 0.4) (x as Record<string, number>)[k] = s === 1 ? i(9) - 1 : f(3000);
  };
  churn(w.projectiles, PROJECTILE_FIELDS as never);
  churn(w.pickups, PICKUP_FIELDS as never);
  churn(w.paint, PAINT_FIELDS as never);
  return w;
}

// Generous limits: the machine may be busy, the work is not.
describe('snapshots', { timeout: 60_000 }, () => {
  it('survive a fuzzed history of deltas, with receivers joining at any point', () => {
    const rng = makeRng(11);
    const enc = new SnapshotEncoder();
    const old = new SnapshotDecoder();
    let late = new SnapshotDecoder();
    let lateReady = false;
    let w = sim.createWorld({ seed: 3 });
    const buf = new Writer();
    let frame = 0;
    for (let n = 0; n < 400; n++) {
      w = randomWorld(rng, w);
      frame += 1 + Math.floor(rng() * 4);
      enc.capture(w, frame);
      enc.write(buf.reset(), n === 0);
      const delta = buf.done();
      expectClose(old.read(new Reader(delta), frame, n === 0), w);
      if (rng() < 0.05) {
        late = new SnapshotDecoder();
        lateReady = false;
      }
      if (!lateReady) enc.write(buf.reset(), true);
      expectClose(late.read(new Reader(buf.done()), frame, !lateReady), w);
      lateReady = true;
    }
  });

  it('carry every field the sim keeps, and stay small in a real six-way fight', () => {
    const w = sim.createWorld({ seed: 9, target: 99 });
    const bots = [0, 1, 2, 3, 4, 5].map((s) => makeBot(s, 2, s + 1));
    for (const b of bots) sim.addPlayer(w, b.slot);
    sim.startMatch(w);
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    const buf = new Writer();
    const sizes: number[] = [];
    const keys: number[] = [];
    const known = {
      world: new Set([...WORLD_FIELDS.map((f) => f[0] as string), 'players', 'projectiles', 'pickups', 'paint', 'chunks', 'hz']),
      player: new Set([...PLAYER_FIELDS.map((f) => f[0] as string), 'slot']),
      projectile: new Set([...PROJECTILE_FIELDS.map((f) => f[0] as string), 'id']),
      pickup: new Set([...PICKUP_FIELDS.map((f) => f[0] as string), 'id']),
      paint: new Set([...PAINT_FIELDS.map((f) => f[0] as string), 'id']),
    };
    const covered = (o: object, s: Set<string>) => {
      for (const k of Object.keys(o)) if (!s.has(k)) throw new Error('not in the codec: ' + k);
    };
    for (let f = 1; f <= 60 * 30; f++) {
      sim.step(w, bots.map((b) => ({ ...b.think(w) })));
      if (f % 2) continue;
      enc.capture(w, f);
      enc.write(buf.reset(), true);
      keys.push(buf.n);
      enc.write(buf.reset(), f === 2);
      sizes.push(buf.n);
      expectClose(dec.read(new Reader(buf.done()), f, f === 2), w);
      covered(w, known.world);
      covered(w.players[0]!, known.player);
      for (const x of w.projectiles) covered(x, known.projectile);
      for (const x of w.pickups) covered(x, known.pickup);
      for (const x of w.paint) covered(x, known.paint);
    }
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const p95 = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)]!;
    console.log(`6 bots: delta avg ${avg(sizes).toFixed(0)} B, p95 ${p95(sizes)} B, max ${Math.max(...sizes)} B; key avg ${avg(keys).toFixed(0)} B`);
    expect(avg(sizes)).toBeLessThan(400);
  });

  it('fail cleanly on garbage', () => {
    const rng = makeRng(4);
    const enc = new SnapshotEncoder();
    const buf = new Writer();
    let w = sim.createWorld({ seed: 3 });
    for (let n = 0; n < 200; n++) {
      w = randomWorld(rng, w);
      enc.capture(w, n + 1);
      enc.write(buf.reset(), true);
      const bad = buf.done().slice(0, rng() < 0.5 ? Math.floor(rng() * buf.n) : buf.n);
      for (let k = 0; k < 6 && bad.length; k++) bad[Math.floor(rng() * bad.length)] = Math.floor(rng() * 256);
      try {
        new SnapshotDecoder().read(new Reader(bad), n + 1, true);
      } catch (e) {
        expect(e).toBeInstanceOf(RangeError);
      }
    }
  });
});

describe('small messages', () => {
  it('inputs round-trip exactly once the aim is on the grid', () => {
    const rng = makeRng(2);
    const w = new Writer();
    const a = makeBatch();
    const b = makeBatch();
    for (let n = 0; n < 500; n++) {
      a.first = Math.floor(rng() * 1e6);
      a.n = 1 + Math.floor(rng() * 48);
      for (let i = 0; i < a.n; i++) {
        a.buttons[i] = Math.floor(rng() * 128);
        a.aim[i] = gridAngle((rng() - 0.5) * 20);
      }
      writeInputs(w.reset(), a);
      const r = new Reader(w.done());
      r.u8();
      expect(readInputs(r, b)).toBe(true);
      expect(b.first).toBe(a.first);
      expect([...b.aim.subarray(0, b.n)]).toEqual([...a.aim.subarray(0, a.n)]);
      expect([...b.buttons.subarray(0, b.n)]).toEqual([...a.buttons.subarray(0, a.n)]);
    }
    for (let q = 0; q < 65536; q += 7) expect(angleToWire(angleFromWire(q))).toBe(q);
  });

  it('heads and events round-trip', () => {
    const rng = makeRng(8);
    const w = new Writer();
    for (let n = 0; n < 300; n++) {
      const frame = 1000 + Math.floor(rng() * 1e6);
      const h: SnapshotHead = { key: rng() < 0.5, ack: frame + Math.floor(rng() * 40) - 5, timedFrame: frame + 3, margin: rng() < 0.3 ? NaN : (rng() - 0.3) * 30 };
      const events: FrameEvent[] = Array.from({ length: Math.floor(rng() * 6) }, (_, i) => ({
        frame: frame - i,
        e: { t: 1 + Math.floor(rng() * 29), tick: 500 - i, a: Math.floor(rng() * 7) - 1, b: Math.floor(rng() * 7) - 1, k: Math.floor(rng() * 200), v: Math.floor(rng() * 1500), x: rng() * 2000, y: rng() * 1000, dx: (rng() - 0.5) * 2, dy: (rng() - 0.5) * 2 } satisfies SimEvent,
      }));
      writeHead(w.reset(), h, frame);
      writeEvents(w, 77, events, frame, 500);
      const r = new Reader(w.done());
      r.u8();
      const g: SnapshotHead = { key: false, ack: 0, timedFrame: 0, margin: 0 };
      expect(readHead(r, g)).toBe(frame);
      expect(g.key).toBe(h.key);
      expect(g.ack).toBe(h.ack);
      if (Number.isNaN(h.margin)) expect(g.margin).toBeNaN();
      else expect(g.margin).toBeCloseTo(h.margin, 1);
      const out: FrameEvent[] = [];
      expect(readEvents(r, frame, out)).toBe(events.length ? 77 : 0);
      events.forEach(({ frame: f, e }, i) => {
        const o = out[i]!;
        expect(o.frame).toBe(f);
        expect(o.e.tick + 500).toBe(e.tick);
        for (const k of ['t', 'a', 'b', 'k', 'v'] as const) expect(o.e[k]).toBe(e[k]);
        for (const k of ['x', 'y', 'dx', 'dy'] as const) expect(o.e[k]).toBeCloseTo(e[k], 0.9);
      });
    }
  });
});

describe('edges', () => {
  it('keeps a tap that starts and ends between two ticks', () => {
    const e = makeEdges();
    feedEdges(e, 4);
    feedEdges(e, 0);
    expect([takeEdges(e), takeEdges(e), takeEdges(e)]).toEqual([4, 0, 0]);
  });
  it('keeps a re-press between two ticks', () => {
    const e = makeEdges();
    feedEdges(e, 16);
    expect(takeEdges(e)).toBe(16);
    feedEdges(e, 0);
    feedEdges(e, 16);
    expect([takeEdges(e), takeEdges(e), takeEdges(e)]).toEqual([0, 16, 16]);
  });
  it('presses once when one sample covers many ticks', () => {
    const e = makeEdges();
    feedEdges(e, 4);
    const got = [0, 0, 0, 0].map(() => takeEdges(e));
    expect(got).toEqual([4, 4, 4, 4]);
  });
  it('always settles on what is held', () => {
    const rng = makeRng(5);
    const e = makeEdges();
    for (let n = 0; n < 2000; n++) {
      const b = Math.floor(rng() * 128);
      for (let k = Math.floor(rng() * 9); k > 0; k--) feedEdges(e, Math.floor(rng() * 128));
      feedEdges(e, b);
      for (let k = 0; k < 3; k++) takeEdges(e);
      expect(takeEdges(e)).toBe(b);
    }
  });
});
