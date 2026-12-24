import { describe, expect, it } from 'vitest';
import { seeded } from '../synth/kit.ts';
import { arrival, fill, midi, PIECES, TUNE, type Note, type Playing } from './score.ts';

const pc = (names: string) => new Set(names.split(' ').map((n) => midi(`${n}4`) % 12));
/** What each piece may play. */
const SCALES: Record<Playing, Set<number>> = {
  title: pc('D Eb E F G A Bb C'),
  lobby: pc('D Eb G A Bb C'),
  fight: pc('D Eb G A Bb C'),
  clutch: pc('D Eb G A C'),
  final: pc('D Eb G A Bb C'),
  results: pc('D E G A B'),
};
const pitches = (n: Note) => [...(n.p === undefined ? [] : [n.p]), ...(n.line ?? []).map((l) => l.p), ...(n.chord ?? [])];

describe('score', () => {
  for (const state of Object.keys(PIECES) as Playing[]) {
    it(`${state}: 96 bars stay in the scale, in the bar and in reach`, () => {
      const wrong: string[] = [];
      for (let seed = 1; seed <= 6; seed++) {
        const piece = PIECES[state](seeded(seed));
        for (let n = 0; n < 96; n++) {
          for (const x of piece.bar(n)) {
            const ok = x.b >= 0 && x.b < piece.beats && x.v > 0 && x.v < 1.25 && pitches(x).every((p) => SCALES[state].has(p % 12) && p >= 38 && p <= 90);
            if (!ok) wrong.push(`seed ${seed} bar ${n}: ${JSON.stringify(x)}`);
          }
        }
      }
      expect(wrong).toEqual([]);
    });
  }

  it('the tune fills eight bars without holes or overlaps, and comes home', () => {
    let t = 0;
    for (const [b, , d] of TUNE) {
      expect(b).toBe(t);
      t += d;
    }
    expect(t).toBe(32);
    expect(TUNE[TUNE.length - 1][1]).toBe('D4');
  });

  it('driving pieces keep a downbeat in every bar', () => {
    for (const state of ['fight', 'clutch', 'final'] as const) {
      const piece = PIECES[state](seeded(3));
      for (let n = 0; n < 48; n++) expect(piece.bar(n).some((x) => x.b === 0 && x.i === 'odaiko'), `${state} ${n}`).toBe(true);
    }
  });

  it('fills end before the change and grow towards it', () => {
    for (const to of ['title', 'lobby', 'fight', 'clutch', 'final', 'results', 'silence'] as const) {
      for (const beats of [0.5, 1, 1.5, 2, 3.5, 4]) {
        for (const n of fill(beats, to)) {
          expect(n.b).toBeGreaterThanOrEqual(0);
          expect(n.b).toBeLessThan(beats);
        }
      }
    }
    expect(fill(4, 'final').length).toBeGreaterThan(fill(1, 'final').length);
    expect(arrival('fight').length).toBeGreaterThan(0);
    expect(arrival('results')).toEqual([]);
  });
});
