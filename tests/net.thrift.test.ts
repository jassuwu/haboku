/** Some hosts count every message, so players send no more than the fight needs. */
import { expect, it } from 'vitest';
import { Reader, Writer } from '../src/shared/net/bytes.ts';
import { MsgInput, MsgPing, NUDGE } from '../src/shared/net/protocol.ts';
import { Btn } from '../src/shared/types.ts';
import { OnlineSession } from '../src/client/net/online.ts';
import { fakeSim } from './net.fake.ts';
import { makeWorldOfPain, restless } from './net.harness.ts';

it('sends half as many packets as ticks while playing, and a trickle when nobody touches anything', async () => {
  const w = makeWorldOfPain({ seed: 4 });
  let packets = 0;
  const say = w.hub.message.bind(w.hub);
  w.hub.message = (peer, data) => {
    if (typeof data !== 'string' && data[0] === MsgInput) packets++;
    say(peer, data);
  };
  const p = await w.seat(w.player({ rtt: 80, jitter: 4 }, { mode: 'create' }));
  p.drive = restless(p, 3);
  w.run(2000);
  packets = 0;
  w.run(10_000);
  expect(packets).toBeGreaterThan(280);
  expect(packets).toBeLessThan(320);

  p.drive = null;
  p.s.setInput(Btn.Right, 0.5);
  w.run(4000);
  const room = [...w.hub.rooms.values()][0]!;
  packets = 0;
  w.run(10_000);
  expect(packets).toBeLessThan(50);
  // The held button is still held, on both sides, and the line is not mistaken for dead.
  const me = room.world.players[p.s.slot]!;
  me.x = 300;
  w.run(700);
  expect(me.x).toBeGreaterThan(400);
  w.run(300);
  expect(p.s.stats.error).toBeLessThan(0.01);

  // The first touch counts as fast as ever.
  const late = room.inputStats.missing;
  p.drive = restless(p, 8);
  w.run(3000);
  expect(room.inputStats.missing - late).toBeLessThan(4);
});

it('answers a nudge once, with a ping of its own', async () => {
  const said: Uint8Array[] = [];
  let hear: (d: Uint8Array) => void = () => {};
  const s = new OnlineSession(
    {
      sim: fakeSim,
      build: 'b',
      now: () => 5000,
      later: () => () => {},
      dial(h) {
        hear = h.message;
        return { send: (d) => typeof d !== 'string' && said.push(d.slice()), close() {} };
      },
    },
    { mode: 'create', profile: { name: 'x', seal: 0 } },
  );
  void s.connect().catch(() => {});
  const w = new Writer().reset();
  w.u8(MsgPing);
  w.uv(NUDGE);
  hear(w.done());
  expect(said.length).toBe(1);
  const r = new Reader(said[0]!);
  expect(r.u8()).toBe(MsgPing);
  // Not zero, or server and client would nudge each other forever.
  expect(r.uv()).toBeGreaterThan(NUDGE);
});
