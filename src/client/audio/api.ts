/** Logical sound names. Each resolves to recorded files when present, else to a synthesised stand-in. */
export type Sfx =
  | 'jump' | 'walljump' | 'land' | 'step'
  | 'punch' | 'punch_heavy' | 'kick' | 'whoosh' | 'slash' | 'slash_hit' | 'thrust' | 'pierce'
  | 'bow_draw' | 'bow_release' | 'arrow_stick' | 'teppo' | 'dokyu' | 'shuriken' | 'shuriken_bounce'
  | 'bomb_throw' | 'bomb_fuse' | 'explosion' | 'gust' | 'flame' | 'ignite'
  | 'thunder_charge' | 'thunder' | 'chain_throw' | 'chain_hit' | 'paint' | 'dragon'
  | 'block' | 'parry' | 'clash' | 'deflect' | 'pickup' | 'drop' | 'throw' | 'empty'
  | 'break' | 'splat' | 'death' | 'fall' | 'splash' | 'telegraph'
  | 'brush_stroke' | 'brush_big' | 'stamp' | 'paper' | 'taiko' | 'taiko_roll' | 'gong'
  | 'ui_hover' | 'ui_press' | 'ui_back' | 'ui_error';

/** Spoken by the announcer. */
export type Voice =
  | 'title' //        "Haboku."
  | 'round_1' | 'round_2' | 'round_3' | 'round_4' | 'round_5' | 'round_n' | 'final_round'
  | 'hajime' //       始め！
  | 'ippon' //        一本！ round won
  | 'aiuchi' //       相打ち double KO
  | 'shobu_ari' //    勝負あり match won
  | 'double_kill' | 'triple_kill'
  | 'mikiri' //       見切り perfect parry
  | 'ryu' //          龍 released
  | 'match_point' | 'victory' | 'defeat' | 'welcome' | 'last_two';

export type MusicState = 'title' | 'lobby' | 'fight' | 'clutch' | 'final' | 'results' | 'silence';

export interface Audio {
  /** Call from a user gesture. Safe to call repeatedly. */
  unlock(): Promise<void>;
  /** pan -1..1, gain 0..1, rate ~0.8..1.25. Small random variation is applied internally. */
  play(name: Sfx, o?: { pan?: number; gain?: number; rate?: number; delay?: number }): void;
  /** Sustained sounds: call every frame with on=true while it lasts (flame, paint, thunder_charge, bow_draw, bomb_fuse). */
  loop(name: Sfx, key: string, on: boolean, o?: { pan?: number; gain?: number; rate?: number }): void;
  /** Queues politely: never talks over itself, drops stale lines. Ducks the music. */
  voice(name: Voice): void;
  music(state: MusicState): void;
  /** 0..1 slow motion: pitches sfx down and low-passes the music. 0 = normal. */
  slowmo(amount: number): void;
  volumes(v: { master: number; music: number; sfx: number; voice: number }): void;
}
export type CreateAudio = () => Audio;
