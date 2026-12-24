/** Hand-made practice stage, so the bots can be worked on without the real levels. */
import { CHUNK_LEN } from '../../constants.ts';
import type { LevelDef, Motion, StrokeDef } from '../../levels/types.ts';
import { Mat } from '../../types.ts';

type S = [pts: [number, number][], r: number, mat: number, motion?: Motion];

export function handLevel(id: string, strokes: S[]): LevelDef {
  let chunk = 0;
  const out: StrokeDef[] = strokes.map(([p, r, mat, motion]) => {
    const pts: number[] = [];
    for (let i = 0; i + 1 < p.length; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[i + 1];
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / CHUNK_LEN));
      for (let k = i ? 1 : 0; k <= n; k++) pts.push(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, r);
    }
    const s: StrokeDef = { pts, mat, chunk0: chunk, hp: 60, motion };
    chunk += pts.length / 3 - 1;
    return s;
  });
  return {
    id, kanji: '試', romaji: 'tameshi', meaning: 'trial',
    haiku: { jp: ['', '', ''], en: ['', '', ''] },
    strokes: out, chunkCount: chunk,
    spawns: [[400, 700], [1500, 700], [960, 480], [620, 700], [1300, 700], [960, 880]],
    drops: [[300, 1600]], hazards: [], gravity: 1, backdrop: 'void', pool: 'normal',
  };
}

export const TRIAL = handLevel('trial', [
  [[[250, 760], [760, 760]], 24, Mat.Solid],
  [[[1160, 760], [1680, 700]], 24, Mat.Solid],
  [[[760, 540], [1160, 540]], 16, Mat.OneWay],
  [[[960, 940], [1000, 940]], 20, Mat.Solid],
  [[[300, 760], [300, 420]], 20, Mat.Solid],
  [[[420, 360], [640, 400]], 18, Mat.Solid],
]);

export const TRIAL_MOVING = handLevel('trial-moving', [
  [[[200, 760], [560, 760]], 24, Mat.Solid],
  [[[1360, 760], [1720, 760]], 24, Mat.Solid],
  [[[640, 740], [820, 740]], 18, Mat.Solid, { type: 'slide', dx: 440, dy: 0, period: 420, phase: 0 }],
  [[[820, 460], [1100, 460]], 18, Mat.Solid, { type: 'swing', cx: 960, cy: 460, amp: 0.3, period: 300, phase: 0 }],
]);
