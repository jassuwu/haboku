/** Stages outside the rotation: the title card and the waiting room. */
import { Mat } from '../../types.ts';
import { glyph } from '../../kanji/index.ts';
import { stage, trace, type Ink, type Warp } from '../pen.ts';

/** Every stroke of a character over a box, climbable from below except for the `solid` uprights. */
function character(ch: string, mx: Warp, my: Warp, o: { R: number; hp?: number; chunk?: number; solid?: number[] }): Ink[] {
  return glyph(ch)!.strokes.map((_, i) => ({
    path: trace(ch, i, mx, my, { R: o.R, min: 6 }),
    mat: o.solid?.includes(i) ? Mat.Solid : Mat.OneWay,
    hp: o.hp,
    chunk: o.chunk,
  }));
}

export const haboku = stage('haboku', {
  pool: 'title',
  backdrop: 'mountains',
  strokes: [
    ...character('破', [[0, 40], [1, 985]], [[0, 60], [1, 1040]], { R: 21, chunk: 46, solid: [2, 7] }),
    ...character('墨', [[0, 935], [1, 1880]], [[0, 60], [1, 1040]], { R: 19, chunk: 46, solid: [0, 4, 12] }),
  ],
  spawns: [[300, 200], [1700, 800], [700, 300], [1300, 600], [1650, 500], [1200, 800], [1500, 100]],
  drops: [[220, 860], [1150, 1700]],
});

export const matsu = stage('matsu', {
  pool: 'lobby',
  backdrop: 'blossoms',
  strokes: character('待', [[0, 210], [1, 1710]], [[0, 40], [1, 1050]], { R: 24, hp: 255, solid: [2, 4, 7] }),
  spawns: [[1000, 500], [1400, 500], [800, 400], [1200, 200], [1500, 200], [1200, 600]],
  drops: [[500, 1600]],
});
