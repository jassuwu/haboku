/**
 * The score, as data: every state is a Piece that writes one bar at a time.
 *
 * One tune holds it together. It is brushed slowly on the title screen by the shakuhachi, shouted by everybody
 * on match point, and comes home in a warmer scale when the match is over. All of it sits on D.
 *   miyako-bushi  D Eb G A Bb (C on the way up)   title, lobby, fight, final
 *   in-sen        D Eb G A C                      clutch
 *   hirajoshi     D E F A Bb                      title's koto asides
 *   yo            D E G A B                       results
 */
import type { MusicState } from '../api.ts';
import type { Drone, Drum, Strings } from './band.ts';

export interface Note {
  /** Beat within the bar. */
  b: number;
  i: Drum | Strings | 'shaku' | 'sho';
  /** 0..1 */
  v: number;
  /** MIDI pitch. */
  p?: number;
  /** Beats. */
  d?: number;
  bend?: number;
  /** Starts this many semitones off and slides in. */
  slide?: number;
  /** shaku: one breath. */
  line?: { b: number; d: number; p: number; v?: number }[];
  breath?: number;
  fall?: number;
  /** sho */
  chord?: readonly number[];
}

export interface Piece {
  bpm: number;
  beats: number;
  /** Where the off-beat sixteenth sits: 0.5 straight, 0.66 triplet. */
  swing: number;
  /** One may leave on a multiple of this many beats. */
  leave: number;
  gain: number;
  /** Seconds the old piece takes to fade once the new one has begun. */
  tail: number;
  drone?: Drone;
  bar(n: number): Note[];
}

export type Rnd = () => number;
export type Playing = Exclude<MusicState, 'silence'>;

// ------------------------------------------------------------ notation

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function midi(name: string): number {
  const m = /^([A-G])(b?)(\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  return 12 * (Number(m[3]) + 1) + STEP[m[1]] - (m[2] ? 1 : 0);
}

/** Sixteenths. X accent, x stroke, o ghost, 2 a pair of thirty-seconds, . rest. */
export function drum(i: Drum, pattern: string, v = 1, from = 0): Note[] {
  const out: Note[] = [];
  const p = pattern.replaceAll(' ', '');
  for (let s = 0; s < p.length; s++) {
    const c = p[s];
    const b = from + s / 4;
    if (c === 'X') out.push({ b, i, v });
    else if (c === 'x') out.push({ b, i, v: v * 0.76 });
    else if (c === 'o') out.push({ b, i, v: v * 0.5 });
    else if (c === '2') out.push({ b, i, v: v * 0.6 }, { b: b + 0.125, i, v: v * 0.74 });
  }
  return out;
}

/** Sixteenths: a note name, with ! accent, ' ghost, ~ leans on the string, / slides in. "-" holds, "." rests. */
export function line(i: Strings, text: string, v = 0.8, up = 0, from = 0): Note[] {
  const out: Note[] = [];
  text.trim().split(/\s+/).forEach((tok, s) => {
    if (tok === '-') {
      if (out.length) out[out.length - 1].d = (out[out.length - 1].d ?? 0.25) + 0.25;
      return;
    }
    if (tok === '.') return;
    const m = /^([A-G]b?\d)([!'~/]*)$/.exec(tok);
    if (!m) throw new Error(`bad token ${tok}`);
    const f = m[2];
    const n: Note = { b: from + s / 4, i, p: midi(m[1]) + up, v: v * (f.includes('!') ? 1.18 : f.includes("'") ? 0.6 : 1) };
    if (f.includes('~')) n.bend = 1;
    if (f.includes('/')) n.slide = -2;
    out.push(n);
  });
  return out;
}

const pick = <T>(r: Rnd, a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length];
/** Bar `n` of a multi-bar pattern written as one string per bar. */
const at = <T>(a: readonly T[], n: number): T => a[((n % a.length) + a.length) % a.length];

/** The empty strings of a shamisen never quite stop: fill some rests with quiet open D and A. */
function sympathetic(notes: Note[], r: Rnd, chance: number): Note[] {
  const busy = new Set(notes.map((n) => Math.round(n.b * 4)));
  const out = [...notes];
  for (let s = 1; s < 16; s++) {
    if (!busy.has(s) && busy.has(s - 1) && r() < chance) out.push({ b: s / 4, i: 'shamisen', p: s % 4 === 2 ? 57 : 50, v: 0.42 });
  }
  return out;
}

// ------------------------------------------------------------ the tune

/** Beat, pitch, length. Eight bars of four; the leap up a fifth and the sigh from Bb are the name of the game. */
export const TUNE: readonly (readonly [b: number, p: string, d: number])[] = [
  [0, 'D4', 1], [1, 'A4', 2], [3, 'Bb4', 1],
  [4, 'A4', 3], [7, 'G4', 1],
  [8, 'Eb4', 1.5], [9.5, 'G4', 0.5], [10, 'A4', 1], [11, 'G4', 1],
  [12, 'Eb4', 1], [13, 'D4', 3],
  [16, 'A4', 1], [17, 'C5', 1], [18, 'D5', 2],
  [20, 'Eb5', 1], [21, 'D5', 2], [23, 'Bb4', 1],
  [24, 'A4', 1], [25, 'Bb4', 0.5], [25.5, 'A4', 0.5], [26, 'G4', 1], [27, 'Eb4', 1],
  [28, 'D4', 4],
];
/** The same tune with the shadows taken out: half steps opened into whole ones. */
const LIGHT: Record<string, string> = { Eb4: 'E4', Bb4: 'B4', C5: 'B4', Eb5: 'E5' };

/** One breath of the tune: beats [from, to) as a single slurred shakuhachi line. */
function breathOf(from: number, to: number, o: { up?: number; light?: boolean; v?: number; breath?: number; fall?: number; lead?: number }): Note {
  const part = TUNE.filter(([b]) => b >= from && b < to);
  return {
    b: o.lead ?? 0,
    i: 'shaku',
    v: o.v ?? 0.8,
    breath: o.breath ?? 0.35,
    fall: o.fall ?? 0.6,
    line: part.map(([b, p, d]) => ({ b: b - from, d, p: midi(o.light ? (LIGHT[p] ?? p) : p) + (o.up ?? 0) })),
  };
}

/** The tune's notes falling in bar n (4/4), for a plucked instrument. */
function tuneBar(n: number, light = false): { b: number; d: number; p: number }[] {
  const from = (n % 8) * 4;
  return TUNE.filter(([b]) => b >= from && b < from + 4).map(([b, p, d]) => ({ b: b - from, d, p: midi(light ? (LIGHT[p] ?? p) : p) }));
}

// ------------------------------------------------------------ title: a sheet of empty paper

function title(r: Rnd): Piece {
  // Koto asides, in answer to each breath. Ko-ro-rin: three strings falling off one plectrum.
  const answers = [
    'A5 - G5 - Eb5 - - - D5~ - - - . . . .',
    'D5 - - - Bb4 A4 - - G4 - - - A4~ - - -',
    '. . A5 - Bb5 - A5 - - - G5 - Eb5 - - -',
    'F5 - E5 - D5 - - - A4~ - - - Bb4 - A4 -', // hirajoshi: a cloud passes
    'D5 A5 - - G5~ - - - Eb5 - D5 - - - - -',
  ];
  const sarari = ['D4', 'G4', 'A4', 'Bb4', 'D5', 'Eb5', 'G5', 'A5', 'Bb5', 'D6'];
  let last = '';
  const answer = (v = 0.62) => {
    let a = pick(r, answers);
    if (a === last) a = pick(r, answers);
    last = a;
    return line('koto', a, v);
  };
  return {
    bpm: 54, beats: 4, swing: 0.5, leave: 1, gain: 1.7, tail: 3,
    drone: { notes: [38, 45, 50], g: 0.15, cutoff: 300 },
    bar(n) {
      const again = Math.floor(n / 16) % 2 === 1;
      const low = (v = 0.6): Note[] => [{ b: 0, i: 'koto', p: 50, v }, { b: 0.06, i: 'koto', p: 57, v: v * 0.85 }];
      switch (n % 16) {
        case 0: return [{ b: 0, i: 'bonsho', v: 0.8 }, ...line('koto', '. . . . . . . . D5 - A4 - Bb4 - A4~ -', 0.6)];
        case 1: return low();
        case 2: return [breathOf(0, 8, { breath: 0.42 })];
        case 3: return low(0.4);
        case 4: return again ? [...answer(), { b: 0, i: 'sho', v: 0.8, d: 7, chord: [69, 70, 74, 79, 81] }] : answer();
        case 5: return [breathOf(8, 16, { breath: 0.38, fall: 1.5 }), ...low(0.45)];
        case 6: return [{ b: 2, i: 'odaiko', v: 0.42 }];
        case 7: return [{ b: 0, i: 'odaiko', v: 0.5 }, { b: 0.5, i: 'odaiko', v: 0.36 }, ...answer(0.55)];
        case 8: return sarari.map((p, i) => ({ b: i * 0.085, i: 'koto' as const, p: midi(p), v: 0.38 + i * 0.03 }));
        case 9: return [breathOf(16, 24, { breath: 0.45, v: 0.9 }), ...low(0.5)];
        case 10: return again ? [{ b: 2.5, i: 'hyoshigi', v: 0.3 }] : [];
        case 11: return answer(0.66);
        case 12: return [breathOf(24, 32, { breath: 0.36, fall: 2 }), ...low(0.5)];
        case 13: return [{ b: 3, i: 'odaiko', v: 0.36 }];
        case 14: return [{ b: 0, i: 'odaiko', v: 0.46 }, ...(again ? answer(0.5) : line('koto', '. . . . . . . . . . A5~ - - - - -', 0.45))];
        default: return [...sarari].reverse().slice(0, 7).map((p, i) => ({ b: 2 + i * 0.11 + i * i * 0.012, i: 'koto' as const, p: midi(p), v: 0.5 - i * 0.025 }));
      }
    },
  };
}

// ------------------------------------------------------------ lobby: the festival band is drunk

function lobby(r: Rnd): Piece {
  const callA = [
    'D4! . . A3 . . D4 Eb4 G4! . Eb4 . D4 . . .',
    'A3! . . Bb3 A3 . G3 . A3! . D4 . . . D4 D4',
  ];
  const callB = [
    'G4! . . A4 . . G4 . Eb4! . D4 . C4 . D4 .',
    'Bb3! . A3 . . . G3 A3 D4!/ . . . D4 . . .',
  ];
  const reply = [
    ['. . . . . . . . . . . . A5 . G5 .', 'Eb5 . . D5 . . . . . . . . . . . .'],
    ['. . . . . . . . . . . . D6 . . Bb5', 'A5 . . G5 . . A5 . . . . . . . . .'],
    ['. . . . . . . . . . . . D5 Eb5 G5 A5', '. . A5 . . . . . . . . . . . . .'],
  ];
  const shimeA = ['X.ox X.x. X.ox x.x.', 'X.ox X.x. XxxX .xx.'];
  const kaneA = ['X.oo x.o. X.oo x.oo', 'X.oo x.o. X.X. X...'];
  const don = ['X... ..x. X... x...', 'X... ..x. ..x. X.x.'];
  const don2 = ['X..x ..X. ..x. X...', 'X..x ..X. x.X. xx..'];
  let rep = pick(r, reply);
  return {
    bpm: 106, beats: 4, swing: 0.62, leave: 2, gain: 1.17, tail: 1.2,
    drone: { notes: [38, 45], g: 0.05, cutoff: 260 },
    bar(n) {
      const f = n % 16;
      if (f % 4 === 0) rep = pick(r, reply);
      // Bars 7 and 15: everybody stops, one man with two sticks does not.
      if (f === 7) return [...drum('hyoshigi', 'X... X... X.X. XXXX', 0.72), ...drum('odaiko', 'X... .... .... ....', 0.8), ...line('shamisen', 'D5!/ . . . . . . . . . . . . . . .')];
      if (f === 15) return [...drum('nagado', 'X... x... 2.2. 2222', 0.75), ...drum('chiki', '.... .... x.x. xxxx', 0.8), ...line('shamisen', 'D4! . . . D4 . . . D4 Eb4 G4 A4 Bb4 A4 G4 Eb4', 0.75)];
      const b = f >= 8 && f < 12;
      const out = [
        ...drum('shime', at(shimeA, n), 0.72),
        ...drum(b ? 'chiki' : 'kane', at(kaneA, n), b ? 0.85 : 0.72).map((x) => (x.v < 0.45 && x.i === 'kane' ? { ...x, i: 'chiki' as const } : x)),
        ...drum('nagado', at(b ? don2 : don, n), 0.76),
        ...drum('ka', '.... x... .... x.x.', 0.6),
      ];
      if (f === 0 || f === 8) out.push({ b: 0, i: 'odaiko', v: 0.8 });
      if (n < 2 && r() < 0.5) return out;
      out.push(...line('shamisen', at(b ? callB : callA, n), 0.76));
      out.push(...line('koto', at(rep, n), 0.62));
      if (f === 5 || f === 13) out.push(...[0.75, 1.5, 2.25].map((x, i) => ({ b: x, i: 'moku' as const, v: 0.62 + i * 0.05 })));
      // In the last four bars the koto remembers a tune from somewhere, far too fast.
      if (f >= 12) out.push(...tuneBar((f - 12) % 4).map((t) => ({ b: t.b, i: 'koto' as const, p: t.p + 12, v: 0.55 })));
      return out;
    },
  };
}

// ------------------------------------------------------------ fight: drums, and somebody angry with three strings

const GROOVES = [
  {
    odaiko: ['X... ..X. ..X. ....', 'X... ..X. ..X. X.x.'],
    nagado: ['..x. x... x..x ..xx', '..x. x... x..x .xXX'],
    shime: ['Xoox ooXo oXoo XoXo', 'Xoox ooXo oXoo XxXx'],
    ka: ['.... X... .... X...', '.... X... .... X..x'],
  },
  {
    odaiko: ['X..X ..X. X... X...', 'X..X ..X. X.X. X.XX'],
    nagado: ['.xx. xx.x .xx. .xx.', '.xx. xx.x .x.x .x..'],
    shime: ['XooX ooXo XoXo XooX', 'XooX ooXo XoXo 2o2o'],
    ka: ['.... .... x... ..x.', '.... .... x..x ..x.'],
  },
  {
    odaiko: ['X.X. .... X.X. ....', 'X.X. ..X. X.X. .X.X'],
    nagado: ['.... X.xx .... X.xx', '.... X.x. .x.x X.xx'],
    shime: ['oXoX oXoX oXoX oXoX', 'oXoX oXoX oXoX XXXX'],
    ka: ['x... x... x... x...', 'x... x... x..x x.x.'],
  },
] as const;

const RIFFS_LOW = [
  ['D3! . D3 A3 . D3 Bb3 A3 D3! . D3 A3 G3 . Eb3 .', 'D3! . D3 A3 . D3 C4 D4 Bb3! A3 G3 Eb3 D3 . D3 .'],
  ['D3! D3 . D3 A3! . G3 A3 . D3 Bb3! . A3 G3 Eb3 .', 'D3! D3 . D3 A3! . C4 . D4! . Bb3 A3 . G3 Eb3 D3'],
  ['D4! . D3 D3 C4 . D3 A3 . D3 Bb3! . A3 . D3 D3', 'G3! . D3 D3 A3 . D3 G3 . Eb3! . D3 Eb3 G3 A3 .'],
] as const;
const RIFFS_HIGH = [
  ['A4! . A4 Bb4 A4 . G4 Eb4 D4! . Eb4 G4 A4 . . .', 'D5!/ . D5 Eb5 D5 C5 A4 . Bb4! A4 G4 Eb4 D4 . D4 D4'],
  ['D5! D5 . A4 . A4 Bb4 A4 G4! G4 . Eb4 . Eb4 G4 .', 'A4! A4 . G4 . Eb4 G4 A4 Bb4! . A4 G4 Eb4 . D4 .'],
  ['G4! . A4 . Bb4! . A4 G4 A4! . D4 D4 A4 . D4 D4', 'C5! . D5 . Eb5! . D5 Bb4 A4!/ . . G4 Eb4 G4 D4 .'],
] as const;

function fight(r: Rnd): Piece {
  let groove = pick(r, GROOVES);
  let low = pick(r, RIFFS_LOW);
  let high = pick(r, RIFFS_HIGH);
  const first = r() < 0.5 ? 0 : 2;
  return {
    bpm: 148, beats: 4, swing: 0.5, leave: 4, gain: 0.72, tail: 0.6,
    drone: { notes: [38, 45], g: 0.1, cutoff: 240 },
    bar(n) {
      const f = (n + first) % 16;
      if (f === 0 && n) {
        groove = pick(r, GROOVES);
        low = pick(r, RIFFS_LOW);
        high = pick(r, RIFFS_HIGH);
      }
      const drums = (v = 1) => [
        ...drum('odaiko', at(groove.odaiko, n), 0.95 * v),
        ...drum('nagado', at(groove.nagado, n), 0.78 * v),
        ...drum('shime', at(groove.shime, n), 0.74 * v),
        ...drum('ka', at(groove.ka, n), 0.74 * v),
      ];
      const root: Note[] = [{ b: 0, i: 'biwa', p: 38, v: 0.85 }];
      if (f < 2) return [...drums(0.84), ...root];
      if (f < 6) return [...drums(0.9), ...root, ...sympathetic(line('shamisen', at(low, f), 0.8), r, 0.3)];
      if (f < 8) {
        // The strings step back: odaiko asks, the small drums answer.
        return f === 6
          ? [...drum('odaiko', 'X..X..X. .... ....', 1), ...drum('nagado', '.... .... X.xX xXxX', 0.85), ...drum('shime', '.... .... XxXx XxXx', 0.76)]
          : [...drum('odaiko', 'X..X..X. X... ....', 1), ...drum('nagado', '.... .... ..XX XXXX', 0.9), ...drum('shime', '.... .... ..Xx 2222', 0.78), { b: 2, i: 'kane', v: 0.8 }];
      }
      if (f < 12) {
        const up: Note[] = [...drums(), ...root, ...sympathetic(line('shamisen', at(high, f), 0.84), r, 0.35), ...drum('kane', 'X... X... X... X.o.', 0.62)];
        if (f === 10) up.push({ b: 0, i: 'shaku', v: 0.95, breath: 0.8, fall: 3, line: [{ b: 0, d: 0.5, p: midi('A5') }, { b: 0.5, d: 2.2, p: midi('Bb5') }] });
        return up;
      }
      if (f < 14) return [...drums(), ...root, { b: 2, i: 'biwa', p: f === 13 ? 39 : 45, v: 0.8 }, ...line('shamisen', at(low, f), 0.84), ...line('shamisen', at(low, f), 0.4, 12)];
      return f === 14
        ? [...drum('odaiko', 'X... X... X... X...', 0.95), ...drum('shime', 'XoXo XoXo XxXx XxXx', 0.74), ...line('shamisen', 'D4! . D4 . Eb4! . Eb4 . G4! . G4 . A4! . A4 .', 0.82), ...root]
        : [...drum('odaiko', 'X.X. X.X. XXXX X...', 0.95), ...drum('nagado', 'x.x. x.x. xxxx X.XX', 0.9), ...drum('shime', 'XxXx XxXx 2222 X...', 0.76), ...line('shamisen', 'Bb4! Bb4 Bb4 Bb4 A4! A4 A4 A4 G4! Eb4 G4 Eb4 D4! . . .', 0.84)];
    },
  };
}

// ------------------------------------------------------------ clutch: two people, one heartbeat

function clutch(r: Rnd): Piece {
  const ticks = ['x.o. x.o. x.o. x.oo', 'x.o. x.oo x.o. xoxo'];
  const stabs = ['Eb5! . . . . . . . . . . . D5 . . .', '. . . . . . A4! . . Eb5! . . . . . .', 'D5! . . Eb5! . . . . . . . . . . C5 A4'];
  return {
    bpm: 168, beats: 4, swing: 0.5, leave: 2, gain: 0.85, tail: 0.5,
    drone: { notes: [38, 39, 50], g: 0.13, cutoff: 210 },
    bar(n) {
      const f = n % 8;
      const heat = Math.min(1, n / 20);
      const out: Note[] = [
        // Lub-dub.
        { b: 0, i: 'odaiko', v: 0.72 + 0.2 * heat },
        { b: 0.5, i: 'odaiko', v: 0.95 },
        ...drum('ka', at(ticks, n), 0.66 + 0.2 * heat),
      ];
      if (n >= 8 || f >= 4) out.push(...drum('shime', f % 2 ? 'oooo oooo ooxo xxXX' : 'oooo oooo oooo ooxo', 0.6 + 0.2 * heat));
      if (n >= 8) out.push({ b: 2, i: 'odaiko', v: 0.7 }, { b: 2.5, i: 'odaiko', v: 0.86 });
      if (f === 1 || f === 5) out.push(...line('koto', pick(r, stabs), 0.8));
      if (f === 2 || f === 3) {
        // One string, bowed by sheer nerves: tremolo a half step above home, then home.
        const p = f === 2 ? 'Eb4' : 'D4';
        for (let s = 0; s < 16; s++) out.push({ b: s / 4, i: 'shamisen', p: midi(p), v: 0.38 + (f === 2 ? s : 15 - s) * 0.02 + 0.1 * heat });
      }
      if (f === 6) out.push({ b: 0, i: 'shaku', v: 0.85, breath: 0.92, fall: 4, line: [{ b: 0, d: 3.5, p: midi('Eb5') }] });
      if (f === 7) out.push(...drum('nagado', '.... .... x.xx XXXX', 0.7 + 0.15 * heat), { b: 2, i: 'biwa', p: 39, v: 0.85 });
      if (f === 0) out.push({ b: 0, i: 'biwa', p: 38, v: 0.9 }, { b: 0, i: 'chiki', v: 0.7 });
      return out;
    },
  };
}

// ------------------------------------------------------------ final: everything

function final(r: Rnd): Piece {
  let groove = pick(r, GROOVES);
  let low = pick(r, RIFFS_LOW);
  // Rolling koto under the tune: which strings belong to each of its eight bars.
  const roll = [
    ['D4', 'A4', 'D5', 'A4'], ['D4', 'G4', 'A4', 'D5'], ['Eb4', 'G4', 'Bb4', 'G4'], ['D4', 'G4', 'A4', 'D5'],
    ['D4', 'A4', 'C5', 'D5'], ['Eb4', 'Bb4', 'Eb5', 'Bb4'], ['Eb4', 'G4', 'A4', 'Bb4'], ['D4', 'A4', 'D5', 'A4'],
  ];
  const bass = [38, 38, 39, 38, 45, 39, 43, 38];
  return {
    bpm: 156, beats: 4, swing: 0.5, leave: 4, gain: 0.71, tail: 1,
    drone: { notes: [38, 45, 50], g: 0.12, cutoff: 330 },
    bar(n) {
      const f = n % 24;
      if (f === 0 && n) {
        groove = pick(r, GROOVES);
        low = pick(r, RIFFS_LOW);
      }
      const drums = [
        ...drum('odaiko', at(groove.odaiko, n), 1),
        ...drum('nagado', at(groove.nagado, n), 0.85),
        ...drum('shime', at(groove.shime, n), 0.78),
        ...drum('ka', at(groove.ka, n), 0.76),
      ];
      if (f < 4) {
        // They walk in.
        const out = [...drums, { b: 0, i: 'biwa' as const, p: 38, v: 0.9 }, ...line('shamisen', at(low, f), 0.82)];
        if (f === 0) out.push({ b: 0, i: 'bonsho', v: 0.9 });
        return out;
      }
      if (f >= 12 && f < 14) {
        return [...drum('odaiko', f === 12 ? 'X..X..X. X..X ..X.' : 'X..X..X. XXXX X...', 1), ...drum('nagado', f === 12 ? '..x...x. ..x. .x.x' : '..x...x. XXXX X.XX', 0.9), ...drum('shime', 'XoXo XoXo XxXx 2222', 0.78), ...drum('kane', 'X... X... X.X. X...', 0.66)];
      }
      const t = f < 12 ? f - 4 : f < 22 ? f - 14 : -1;
      if (t < 0) {
        return [...drum('odaiko', 'X.X. X.X. X.X. XXXX', 1), ...drum('nagado', 'xxXx xxXx XXXX 2222', 0.85), ...drum('shime', 'XxXx XxXx 2222 2222', 0.76), ...line('shamisen', f === 22 ? 'D4! D4 D4 D4 Eb4! Eb4 Eb4 Eb4 G4! G4 G4 G4 A4! A4 A4 A4' : 'Bb4! Bb4 Bb4 Bb4 C5! C5 C5 C5 D5! D5 D5 D5 Eb5! Eb5 Eb5 Eb5', 0.8), { b: 0, i: 'biwa', p: f === 22 ? 38 : 39, v: 0.9 }];
      }
      const out: Note[] = [...drums, { b: 0, i: 'biwa', p: bass[t], v: 0.9 }, { b: 2, i: 'biwa', p: bass[t], v: 0.75 }, ...drum('kane', 'X.o. X.o. X.o. X.oo', 0.62)];
      // Strings beat the tune out in eighths, flute carries it across the top.
      for (const m of tuneBar(t)) {
        for (let s = 0; s < m.d - 0.01; s += 0.5) out.push({ b: m.b + s, i: 'shamisen', p: m.p, v: s ? 0.64 : 0.96 });
      }
      if (t % 2 === 0) out.push(breathOf(t * 4, t * 4 + 8, { up: 12, v: 1, breath: 0.4, fall: 1 }));
      for (let s = 0; s < 8; s++) out.push({ b: s / 2 + 0.25, i: 'koto', p: midi(at(roll[t], s)) + (f >= 14 ? 12 : 0), v: 0.52 });
      return out;
    },
  };
}

// ------------------------------------------------------------ results: the ink is drying

function results(r: Rnd): Piece {
  const under = [['D3', 'A3', 'D4', 'A4'], ['D3', 'G3', 'B3', 'D4'], ['E3', 'B3', 'E4', 'G4'], ['D3', 'A3', 'D4', 'G4'], ['A3', 'E4', 'A4', 'E4'], ['G3', 'D4', 'G4', 'B4'], ['E3', 'A3', 'B3', 'E4'], ['D3', 'A3', 'D4', 'A4']];
  const airs = [[69, 71, 74, 76, 81], [67, 71, 74, 79, 81]] as const;
  return {
    bpm: 69, beats: 4, swing: 0.5, leave: 1, gain: 2, tail: 3,
    drone: { notes: [38, 45, 50], g: 0.09, cutoff: 330 },
    bar(n) {
      const f = n % 20;
      const t = f % 10;
      if (t === 0) {
        const out: Note[] = [{ b: 0, i: 'sho', v: 0.9, d: 7.5, chord: airs[0] }, ...['D3', 'A3', 'D4', 'E4', 'A4', 'D5', 'E5', 'A5'].map((p, i) => ({ b: 0.5 + i * 0.12, i: 'koto' as const, p: midi(p), v: 0.5 + i * 0.03 }))];
        if (f === 0) out.push({ b: 0, i: 'bonsho', v: 0.65 });
        return out;
      }
      if (t === 9) return [{ b: 0, i: 'odaiko', v: 0.4 }, ...line('koto', pick(r, ['. . . . A5 - - - B5 - A5~ - - - - -', '. . . . D5 - E5 - A5~ - - - - - - -']), 0.5)];
      const m = t - 1;
      const out: Note[] = under[m].map((p, i) => ({ b: i * 0.5, i: 'koto' as const, p: midi(p), v: 0.46 - i * 0.03 }));
      if (m % 4 === 0) out.push({ b: 0, i: 'odaiko', v: 0.42 });
      if (m % 4 === 3) out.push({ b: 0, i: 'sho', v: 0.7, d: 6, chord: airs[m > 4 ? 0 : 1] });
      if (f < 10) for (const x of tuneBar(m, true)) out.push({ b: x.b, i: 'koto', p: x.p + 12, v: 0.68 });
      else if (m % 2 === 0) out.push(breathOf(m * 4, m * 4 + 8, { light: true, v: 0.75, breath: 0.34, fall: 0.4 }));
      return out;
    },
  };
}

export const PIECES: Record<Playing, (r: Rnd) => Piece> = { title, lobby, fight, clutch, final, results };

// ------------------------------------------------------------ getting from one to the next

const HOT: Partial<Record<MusicState, number>> = { lobby: 1, fight: 2, clutch: 2, final: 3 };

/** A drum fill for the last `beats` beats before the change. Beats count from the start of the fill. */
export function fill(beats: number, to: MusicState): Note[] {
  const heat = HOT[to] ?? 0;
  const whole = Math.floor(beats + 1e-6);
  const lead = beats - whole;
  const out: Note[] = [];
  if (!heat) {
    // Winding down: the drum slows to a stop by itself.
    [0, 0.5, 1.25, 2.25, 3.5].filter((b) => b < beats - 0.3).forEach((b, i) => out.push({ b, i: 'nagado', v: 0.72 - i * 0.11 }));
    if (to === 'silence') out.push({ b: Math.max(0, beats - 0.01), i: 'odaiko', v: 0.7 });
    return out;
  }
  const cells: Record<number, readonly [nagado: string, shime: string, odaiko: string]> = {
    1: ['XxXX', 'xxXX', 'X...'],
    2: ['x.xx', 'xoxx', 'X.X.'],
    3: ['x.x.', 'xoxo', 'X...'],
    4: ['..x.', 'xo.o', 'X...'],
  };
  for (let i = whole; i > 0; i--) {
    const [n, s, o] = cells[Math.min(i, 4)];
    const b = lead + whole - i;
    const v = 0.95 - 0.09 * (i - 1);
    out.push(...drum('nagado', heat > 1 && i === 1 ? 'XX22' : n, 0.9 * v, b), ...drum('shime', s, 0.76 * v, b));
    if (heat > 1) out.push(...drum('odaiko', o, 0.95 * v, b));
  }
  if (!whole) out.push(...drum('nagado', 'x', 0.7, Math.max(0, beats - 0.25)));
  else if (heat === 1) out.push(...drum('hyoshigi', 'x.x.', 0.6, lead + whole - 1));
  return out;
}

/** What lands on the first beat of the new piece. */
export function arrival(to: MusicState): Note[] {
  const heat = HOT[to] ?? 0;
  if (!heat) return [];
  const out: Note[] = [{ b: 0, i: 'odaiko', v: 1 }, { b: 0, i: 'kane', v: heat > 1 ? 0.95 : 0.7 }];
  if (heat > 2) out.push({ b: 0, i: 'nagado', v: 1 });
  return out;
}
