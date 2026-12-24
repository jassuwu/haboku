/** The same Room, in this tab: practice, and the fight behind the title. Nothing to predict. */
import type { MakeBot } from '../../shared/bot/api.ts';
import type { Sim } from '../../shared/sim/api.ts';
import type { Profile, RoomInfo, RoomSettings, SimEvent, World } from '../../shared/types.ts';
import { feedEdges, makeEdges, resetEdges, takeEdges } from '../../shared/net/edges.ts';
import { TICK_MS, type ServerMsg } from '../../shared/net/protocol.ts';
import { Room } from '../../shared/net/room.ts';
import type { LocalOpts, NetStats, Session, SessionEvents } from './api.ts';
import { makeEmitter } from './emitter.ts';
import { View } from './view.ts';

const ME = 1;
/** Longest stretch of time made up for in one frame. A hidden tab simply pauses. */
const MAX_FRAME_MS = 100;

export interface LocalDeps {
  sim: Sim;
  makeBot: MakeBot;
  now(): number;
}

export class LocalSession implements Session {
  readonly kind = 'local' as const;
  readonly slot: number;
  readonly stats: NetStats = { rtt: 0, jitter: 0, lead: 0, error: 0 };
  room: RoomInfo;

  private r: Room;
  private sim: Sim;
  private prev: World;
  private v: View;
  private edges = makeEdges();
  private aim = 0;
  private last = -1;
  private owed = 0;
  private events: SimEvent[] = [];
  private bus = makeEmitter<SessionEvents>();
  private over = false;

  constructor(d: LocalDeps, o: LocalOpts) {
    this.sim = d.sim;
    this.r = new Room(
      {
        code: '',
        local: true,
        ...(o.seed === undefined ? {} : { seed: o.seed }),
        ...(o.level === undefined ? {} : { level: o.level }),
        settings: o.target === undefined ? {} : { target: o.target },
      },
      {
        sim: d.sim,
        makeBot: d.makeBot,
        now: d.now,
        random: Math.random,
        send: (_, data) => {
          if (typeof data === 'string') this.hear(JSON.parse(data) as ServerMsg);
          return true;
        },
        drop: () => {},
      },
    );
    if (o.profile) this.r.join(ME, { profile: o.profile });
    this.slot = this.r.slotOf(ME);
    for (const b of o.bots) this.r.addBot(b.skill);
    if (o.autostart) this.r.start();
    this.room = this.r.info();
    this.prev = d.sim.cloneWorld(this.r.world);
    this.v = new View(this.r.world, d.sim.cloneWorld);
    this.v.me = this.slot;
    this.v.build(this.prev, this.r.world, 1, 0, null);
  }

  private hear(m: ServerMsg): void {
    if (m.t === 'room') {
      this.room = m.room;
      this.bus.emit('room', m.room);
    } else if (m.t === 'emote') this.bus.emit('emote', { slot: m.slot, emote: m.n });
  }

  setInput(buttons: number, aim: number): void {
    feedEdges(this.edges, buttons);
    if (Number.isFinite(aim)) this.aim = aim;
  }

  update(now: number): void {
    if (this.over) return;
    const dt = this.last < 0 ? 0 : Math.max(0, now - this.last);
    this.last = now;
    if (dt > 1000) resetEdges(this.edges, this.edges.want);
    this.owed += Math.min(dt, MAX_FRAME_MS) / TICK_MS;
    while (this.owed >= 1) {
      this.owed--;
      this.r.hold(ME, takeEdges(this.edges), this.aim);
      this.sim.copyWorld(this.prev, this.r.world);
      for (const e of this.r.tick()) this.events.push(e);
    }
    const me = this.slot >= 0 ? this.r.world.players[this.slot] : undefined;
    this.v.liveAim = me?.alive && me.aim === this.used() ? this.aim : NaN;
    this.v.build(this.prev, this.r.world, this.owed, dt, null);
  }
  private used(): number {
    return this.r.aimOf(this.slot);
  }

  get view(): World {
    return this.v.world;
  }
  takeEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  on<K extends keyof SessionEvents>(k: K, fn: (e: SessionEvents[K]) => void): () => void {
    return this.bus.on(k, fn);
  }
  private tell(m: Record<string, unknown>): void {
    if (this.over) return;
    this.r.control(ME, m);
    this.r.flush();
  }
  setReady(v: boolean): void {
    this.tell({ t: 'ready', v });
  }
  start(): void {
    this.tell({ t: 'start' });
  }
  addBot(skill: number): void {
    this.tell({ t: 'bot', skill });
  }
  kick(slot: number): void {
    this.tell({ t: 'kick', slot });
  }
  setSettings(s: Partial<RoomSettings>): void {
    this.tell({ t: 'settings', s });
  }
  setProfile(p: Profile): void {
    this.tell({ t: 'profile', p });
  }
  emote(n: number): void {
    this.tell({ t: 'emote', n });
  }
  leave(): void {
    this.over = true;
  }
}
