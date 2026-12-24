import { describe, expect, it } from 'vitest';
import { EventGate, SLACK } from '../src/client/net/gate.ts';
import { Ev, Phase, type SimEvent } from '../src/shared/types.ts';

const e = (t: number, o: Partial<SimEvent> = {}): SimEvent => ({ t, tick: 0, a: 0, b: -1, k: 0, v: 0, x: 0, y: 0, dx: 0, dy: 0, ...o });

function gate() {
  const g = new EventGate();
  g.me = 0;
  let id = 1;
  return {
    g,
    heard: () => g.out.splice(0).map((f) => f.e.t),
    /** Replay the timeline, predicting these [event, frame] pairs. */
    replay(list: [SimEvent, number][]) {
      g.rewind();
      for (const [x, f] of list) g.predicted([x], f);
    },
    confirm: (x: SimEvent, f: number) => g.confirmed(x, f, id++),
  };
}

describe('event gate', () => {
  it('plays my jump at once, then never again', () => {
    const { g, heard, replay, confirm } = gate();
    g.predicted([e(Ev.Jump)], 100);
    expect(heard()).toEqual([Ev.Jump]);
    for (let snap = 90; snap < 100; snap += 2) {
      g.settle(snap, snap + 8);
      replay([[e(Ev.Jump), 100]]);
    }
    confirm(e(Ev.Jump), 100);
    g.settle(100, 108);
    replay([]);
    expect(heard()).toEqual([]);
  });

  it('recognises my jump when it really happened a few ticks away', () => {
    for (const off of [-4, -1, 1, 5]) {
      const { g, heard, replay, confirm } = gate();
      g.predicted([e(Ev.Jump)], 100);
      g.settle(96, 104);
      replay([[e(Ev.Jump), 100 + off]]);
      confirm(e(Ev.Jump), 100 + off);
      expect(heard()).toEqual([Ev.Jump]);
    }
  });

  it('keeps six quick bolts six, even when all land late', () => {
    for (const off of [0, 3, 5]) {
      const { g, heard, replay, confirm } = gate();
      const at = [100, 106, 112, 118, 124, 130];
      const shot = () => e(Ev.Shoot, { k: 3 });
      at.forEach((f) => g.predicted([shot()], f));
      for (let snap = 98; snap <= 140; snap += 2) {
        at.filter((f) => f + off > snap - 2 && f + off <= snap).forEach((f) => confirm(shot(), f + off));
        g.settle(snap, snap + 6);
        replay(at.filter((f) => f + off > snap).map((f) => [shot(), f + off]));
      }
      expect(heard()).toHaveLength(6);
    }
  });

  it('does not let an echo swallow a new shot in the same replay', () => {
    const { g, heard, replay } = gate();
    g.predicted([e(Ev.Shoot)], 100);
    g.predicted([e(Ev.Shoot)], 106);
    heard();
    replay([
      [e(Ev.Shoot), 100],
      [e(Ev.Shoot), 106],
      [e(Ev.Shoot), 112],
    ]);
    expect(heard()).toHaveLength(1);
  });

  it('holds deaths, phases and foreign blasts until confirmed', () => {
    const { g, heard, replay, confirm } = gate();
    const list = [e(Ev.Death, { a: 0, b: 1 }), e(Ev.Phase, { k: Phase.RoundEnd }), e(Ev.Explode, { a: 2 }), e(Ev.Break, { k: 9 }), e(Ev.Jump, { a: 3 }), e(Ev.Hit, { a: 2, b: 0 })];
    g.predicted(list, 50);
    replay(list.map((x) => [x, 50]));
    expect(heard()).toEqual([]);
    list.forEach((x) => confirm(x, 50));
    expect(heard()).toEqual(list.map((x) => x.t));
  });

  it('plays my own blast and the holes it makes at once', () => {
    const { g, heard, confirm } = gate();
    const boom = [e(Ev.Explode, { a: 0 }), e(Ev.Break, { a: -1, k: 7 }), e(Ev.Break, { a: -1, k: 8 })];
    g.predicted(boom, 60);
    expect(heard()).toEqual([Ev.Explode, Ev.Break, Ev.Break]);
    boom.forEach((x) => confirm(x, 60));
    expect(heard()).toEqual([]);
  });

  it('waits for an input stuck in the network, however long', () => {
    const { g, heard, replay, confirm } = gate();
    g.predicted([e(Ev.Jump)], 100);
    for (let snap = 90; snap < 160; snap += 2) {
      g.settle(snap, 95); // the server has not seen frame 100 yet
      replay([]);
    }
    confirm(e(Ev.Jump), 160);
    expect(heard()).toEqual([Ev.Jump]);
  });

  it('forgets a prediction that never came true, so the next real one is heard', () => {
    const { g, heard, replay, confirm } = gate();
    g.predicted([e(Ev.PickUp, { k: 4 })], 100);
    heard();
    for (let snap = 100; snap <= 100 + SLACK + 2; snap += 2) {
      g.settle(snap, snap + 6);
      replay([]);
    }
    confirm(e(Ev.PickUp, { k: 4 }), 104 + SLACK);
    expect(heard()).toEqual([Ev.PickUp]);
  });

  it('ignores a repeated delivery', () => {
    const g = new EventGate();
    g.confirmed(e(Ev.Death), 10, 5);
    g.confirmed(e(Ev.Death), 10, 5);
    g.confirmed(e(Ev.Drop), 10, 4);
    expect(g.out).toHaveLength(1);
  });
});
