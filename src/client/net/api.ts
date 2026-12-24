import type { Profile, RoomInfo, RoomSettings, SimEvent, World } from '../../shared/types.ts';

export interface NetStats {
  /** ms, smoothed. 0 for local play. */
  rtt: number;
  jitter: number;
  /** Ticks the client runs ahead of the last snapshot. */
  lead: number;
  /** Size of the last correction to the local fighter, world units. */
  error: number;
}

export type SessionEvents = {
  /** Roster, settings or host changed. */
  room: RoomInfo;
  emote: { slot: number; emote: number };
  /** Connection lost for good. */
  closed: { reason: string };
  /** Connection dropped, trying again. */
  reconnecting: { attempt: number };
  reconnected: undefined;
};

/** A game in progress, online or local. The app never knows which. */
export interface Session {
  readonly kind: 'online' | 'local';
  readonly room: RoomInfo;
  /** My slot, or -1 when spectating (attract mode, room full). */
  readonly slot: number;
  readonly stats: NetStats;

  /** Latest controls; sampled once per tick. */
  setInput(buttons: number, aim: number): void;
  /** Advance prediction to `now` (performance.now()). Once per rendered frame. */
  update(now: number): void;
  /** World to draw this frame: interpolated between ticks, with corrections smoothed out.
   *  Reused between frames; do not keep references. */
  readonly view: World;
  /** Events since the last call, each exactly once even when predicted and confirmed. */
  takeEvents(): SimEvent[];

  on<K extends keyof SessionEvents>(k: K, fn: (e: SessionEvents[K]) => void): () => void;

  setReady(ready: boolean): void;
  /** Host only; ignored otherwise. */
  start(): void;
  addBot(skill: number): void;
  kick(slot: number): void;
  setSettings(s: Partial<RoomSettings>): void;
  setProfile(p: Profile): void;
  emote(n: number): void;
  leave(): void;
}

export interface LocalOpts {
  profile: Profile | null; // null = spectate (attract mode)
  bots: { skill: number }[];
  /** LEVELS index to pin (attract mode uses the title stage). */
  level?: number;
  /** Skip the lobby. */
  autostart?: boolean;
  target?: number;
  seed?: number;
}

export interface Net {
  /** Rejects with an Error whose message is ready to show to a player. */
  create(p: Profile, s: Partial<RoomSettings>): Promise<Session>;
  join(p: Profile, code: string): Promise<Session>;
  /** Any public room with space, or a fresh public one. */
  quick(p: Profile): Promise<Session>;
  local(o: LocalOpts): Session;
}
