/** Real Hub, real sessions, invented time and a network that misbehaves on request. */
import type { MakeBot } from '../src/shared/bot/api.ts';
import type { Sim } from '../src/shared/sim/api.ts';
import { makeRng } from '../src/shared/rng.ts';
import { Btn, type SimEvent, type World } from '../src/shared/types.ts';
import { Hub, type Limits } from '../src/shared/net/hub.ts';
import { TICK_MS } from '../src/shared/net/protocol.ts';
import { OnlineSession } from '../src/client/net/online.ts';
import type { WireHandlers } from '../src/client/net/wire.ts';
import { fakeBot, fakeSim } from './net.fake.ts';

export interface LinkOpts {
  /** Round trip, ms. */
  rtt: number;
  /** Extra one-way delay, exponential with this mean. */
  jitter?: number;
  /** Every `every` ms nothing gets through for `for` ms, then all of it at once, like TCP after a loss. */
  stall?: { every: number; for: number };
}

export interface Player {
  s: OnlineSession;
  heard: SimEvent[];
  /** Called every rendered frame before update(). */
  drive: ((t: number) => void) | null;
  onFrame: ((t: number) => void) | null;
  /** Stop rendering, like a hidden tab. */
  hidden: boolean;
  /** Pull the plug: the socket dies without a word. */
  cut(): void;
  /** Refuse new connections while true. */
  offline: boolean;
  bytesDown: number;
  messagesDown: number;
}

export function makeWorldOfPain(o: { sim?: Sim; makeBot?: MakeBot; seed?: number; limits?: Partial<Limits> } = {}) {
  const sim = o.sim ?? fakeSim;
  const rng = makeRng(o.seed ?? 1);
  let t = 1000;
  let order = 0;
  let queue: { at: number; n: number; fn: () => void }[] = [];
  const at = (when: number, fn: () => void) => {
    const e = { at: Math.max(when, t), n: order++, fn };
    let i = queue.length;
    while (i > 0 && (queue[i - 1]!.at > e.at || (queue[i - 1]!.at === e.at && queue[i - 1]!.n > e.n))) i--;
    queue.splice(i, 0, e);
    return () => void (queue = queue.filter((x) => x !== e));
  };

  interface Sock {
    h: WireHandlers;
    link: LinkOpts;
    up: number;
    down: number;
    open: boolean;
    who: Player;
  }
  const socks = new Map<number, Sock>();
  let nextPeer = 1;
  const arrival = (s: Sock, dir: 'up' | 'down') => {
    let when = t + s.link.rtt / 2 - (s.link.jitter ?? 0) * Math.log(1 - rng());
    const st = s.link.stall;
    if (st) {
      const into = when % st.every;
      if (into < st.for) when += st.for - into;
    }
    // One ordered stream: nothing overtakes.
    return (s[dir] = Math.max(s[dir] + 0.01, when));
  };

  const logs: string[] = [];
  /** Everything that really happened, across all rooms. */
  const truth: SimEvent[] = [];
  const hooks: { onServerStep: ((w: World) => void) | null } = { onServerStep: null };
  const hub = new Hub({
    sim: {
      ...sim,
      step(w, inputs, out) {
        const from = out?.length ?? 0;
        sim.step(w, inputs, out);
        if (out) for (let i = from; i < out.length; i++) truth.push({ ...out[i]! });
        hooks.onServerStep?.(w);
      },
    },
    makeBot: o.makeBot ?? fakeBot,
    build: 'test',
    now: () => t,
    random: makeRng((o.seed ?? 1) + 77),
    log: (m) => logs.push(m),
    send(peer, data) {
      const s = socks.get(peer);
      if (!s?.open) return false;
      const copy = typeof data === 'string' ? data : data.slice();
      s.who.bytesDown += copy.length;
      s.who.messagesDown++;
      at(arrival(s, 'down'), () => s.open && s.h.message(copy));
      return true;
    },
    drop(peer) {
      const s = socks.get(peer);
      if (!s) return;
      at(arrival(s, 'down'), () => {
        if (!s.open) return;
        s.open = false;
        socks.delete(peer);
        hub.closed(peer);
        s.h.close();
      });
    },
    ...(o.limits ? { limits: o.limits } : {}),
  });

  const start = t;
  let ticks = 0;
  const beat = () => {
    hub.tick();
    ticks++;
    at(start + ticks * TICK_MS, beat);
  };
  at(t, beat);

  function player(link: LinkOpts, hello: { mode: 'create' | 'join' | 'quick'; code?: string; name?: string; settings?: object }, fps = 60, address = 'home'): Player {
    const p: Player = {
      s: null as unknown as OnlineSession, heard: [], drive: null, onFrame: null, hidden: false, offline: false, bytesDown: 0, messagesDown: 0,
      cut() {
        for (const [id, s] of socks) {
          if (s.who !== p) continue;
          s.open = false;
          socks.delete(id);
          hub.closed(id);
          s.h.close();
        }
      },
    };
    p.s = new OnlineSession(
      {
        sim,
        build: 'test',
        now: () => t,
        later: (ms, fn) => at(t + ms, fn),
        dial(h) {
          const id = nextPeer++;
          const s: Sock = { h, link, up: 0, down: 0, open: true, who: p };
          if (p.offline) {
            at(t + 50, () => h.close());
            return { send() {}, close() {} };
          }
          socks.set(id, s);
          at(t + link.rtt * 1.5, () => {
            if (!s.open) return;
            hub.open(id, address);
            h.open();
          });
          return {
            send(data) {
              if (!s.open) return;
              const copy = typeof data === 'string' ? data : data.slice();
              at(arrival(s, 'up'), () => s.open && hub.message(id, copy));
            },
            close() {
              if (!s.open) return;
              at(arrival(s, 'up'), () => {
                s.open = false;
                socks.delete(id);
                hub.closed(id);
              });
              h.close();
            },
          };
        },
      },
      { mode: hello.mode, profile: { name: hello.name ?? 'P', seal: 1 }, ...(hello.code ? { code: hello.code } : {}), ...(hello.settings ? { settings: hello.settings } : {}) },
    );
    const phase = rng() * 16;
    let n = 0;
    const first = t + phase;
    const frame = () => {
      n++;
      at(first + (n * 1000) / fps + rng() * 1.5, frame);
      if (p.hidden) return;
      p.drive?.(t);
      p.s.update(t);
      p.heard.push(...p.s.takeEvents());
      if (p.s.stats.lead || p.s.slot >= 0) p.onFrame?.(t);
    };
    at(first, frame);
    return p;
  }

  /** Run invented time for `ms`. */
  function run(ms: number) {
    const end = t + ms;
    while (queue.length && queue[0]!.at <= end) {
      const e = queue.shift()!;
      t = e.at;
      e.fn();
    }
    t = end;
  }
  /** Connect and run until seated. */
  async function seat(p: Player): Promise<Player> {
    let state = 0;
    let err: unknown;
    p.s.connect().then(
      () => (state = 1),
      (e: unknown) => {
        state = 2;
        err = e;
      },
    );
    for (let i = 0; i < 600 && !state; i++) {
      run(20);
      await Promise.resolve();
      await Promise.resolve();
    }
    if (state !== 1) throw err ?? new Error('never seated');
    return p;
  }

  return { hub, hooks, run, seat, player, logs, truth, now: () => t, at };
}

/** A restless human: runs, jumps, shoots, swings the mouse. */
export function restless(p: Player, seed: number, me = p): (t: number) => void {
  const rng = makeRng(seed);
  let until = 0;
  let buttons = 0;
  let aim = 0;
  return (t) => {
    if (t > until) {
      until = t + 60 + rng() * 260;
      const r = rng();
      buttons = r < 0.4 ? Btn.Left : r < 0.8 ? Btn.Right : 0;
      if (rng() < 0.4) buttons |= Btn.Jump;
      if (rng() < 0.35) buttons |= Btn.Attack;
      if (rng() < 0.08) buttons |= Btn.Throw;
    }
    aim += (rng() - 0.5) * 0.2;
    me.s.setInput(buttons, aim);
  };
}

export const count = (list: readonly SimEvent[], t: number, f: (e: SimEvent) => boolean = () => true): number => list.filter((e) => e.t === t && f(e)).length;
