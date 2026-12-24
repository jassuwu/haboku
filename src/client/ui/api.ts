import type { Profile, RoomInfo, RoomSettings, World } from '../../shared/types.ts';
import type { NetStats } from '../net/api.ts';

export interface Settings {
  master: number; // 0..1
  music: number;
  sfx: number;
  voice: number;
  shake: number; // 0..1
  /** Tone down inverted flashes. Defaults to on when prefers-reduced-motion. */
  calmFlashes: boolean;
  /** 'auto': high, unless this device turns out too slow for it. */
  quality: 'auto' | 'low' | 'high';
}

/** What the player asked for. The app does it. */
export interface UIActions {
  create(p: Profile): void;
  join(p: Profile, code: string): void;
  quick(p: Profile): void;
  practice(p: Profile, bots: number, skill: number): void;
  leave(): void;
  ready(v: boolean): void;
  start(): void;
  addBot(skill: number): void;
  kick(slot: number): void;
  settings(s: Partial<RoomSettings>): void;
  emote(n: number): void;
  rematch(): void;
  /** Save the painting on display (index into the gallery). */
  savePainting(i: number): void;
  /** Send it to somebody. The UI offers "Share" only when the app provides this. */
  sharePainting?(i: number): void;
  audioSettings(s: Settings): void;
  /** Any hover / press / confirm, for sounds. */
  sound(kind: 'hover' | 'press' | 'back' | 'error' | 'stamp'): void;
}

export interface PaintingCard {
  url: string; // object URL
  round: number;
  kanji: string;
  meaning: string;
  winner: number; // slot or -1
}

export type Screen = 'title' | 'connecting' | 'playing';

/** All DOM: menus, lobby panel, HUD, results, settings, touch controls. */
export interface UI {
  readonly profile: Profile;
  readonly options: Settings;
  show(s: Screen, detail?: string): void;
  /** Player-readable failure, shown on the title screen. */
  error(message: string): void;
  toast(message: string): void;
  room(info: RoomInfo, mySlot: number): void;
  /** Once per frame while playing. Must be cheap: diff before touching the DOM. */
  hud(w: World, mySlot: number, stats: NetStats): void;
  /** MatchEnd: winner and every round's painting. */
  results(o: { room: RoomInfo; world: World; mySlot: number; paintings: PaintingCard[]; canRematch: boolean } | null): void;
  emote(slot: number, n: number): void;
  /** Touch controls, if this device needs them. Merged with keyboard / pad by the app. */
  touch(): { buttons: number; aim: number | null } | null;
  /** True while a text field or dialog owns the keyboard. */
  readonly capturing: boolean;
  /** CSS pixels at each edge covered by paper of the UI's own (title strip, lobby strip), so the camera can
   *  frame what is left. Cheap to read every frame; the same object every time. */
  readonly insets?: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}
export type CreateUI = (root: HTMLElement, a: UIActions) => UI;

/** Emote kanji, index = emote number. Drawn over the fighter's head by the app. */
export const EMOTES = ['笑', '怒', '泣', '礼'] as const;
