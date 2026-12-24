/** Hand-made stage with every material, motion and hazard, for looking at brushwork. */
import { CHUNK_LEN } from '../src/shared/constants.ts';
import type { LevelDef, Motion, StrokeDef } from '../src/shared/levels/types.ts';
import { Mat } from '../src/shared/types.ts';

let chunk = 0;
function stroke(way: number[], mat: number, hp = 60, motion?: Motion): StrokeDef {
  const pts: number[] = [];
  for (let i = 0; i + 5 < way.length; i += 3) {
    const [x0, y0, r0, x1, y1, r1] = way.slice(i, i + 6) as [number, number, number, number, number, number];
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / CHUNK_LEN));
    for (let k = i ? 1 : 0; k <= n; k++) pts.push(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, r0 + ((r1 - r0) * k) / n);
  }
  const s: StrokeDef = { pts, mat, chunk0: chunk, hp, ...(motion ? { motion } : {}) };
  chunk += pts.length / 3 - 1;
  return s;
}

const strokes = [
  stroke([340, 420, 34, 640, 400, 30, 1000, 396, 34, 1260, 420, 40], Mat.Solid),
  stroke([820, 200, 36, 800, 420, 32, 700, 640, 34, 560, 800, 26, 430, 890, 10], Mat.Solid),
  stroke([500, 760, 20, 760, 750, 20], Mat.OneWay),
  stroke([860, 760, 26, 1180, 760, 26], Mat.Ice),
  stroke([1270, 760, 28, 1520, 760, 28], Mat.Bounce),
  stroke([1330, 250, 24, 1590, 240, 24], Mat.Crumble, 20),
  stroke([1580, 560, 20, 1700, 560, 20], Mat.Deadly, 255, { type: 'slide', dx: -160, dy: 0, period: 240, phase: 0 }),
  stroke([950, 580, 22, 1210, 580, 22], Mat.Solid, 60, { type: 'spin', cx: 1080, cy: 580, period: 600, phase: 0 }),
];

export const testLevel: LevelDef = {
  id: 'test', kanji: '試', romaji: 'shi', meaning: 'trial',
  haiku: { jp: ['筆おろす', '墨の香に立つ', '冬の朝'], en: ['', '', ''] },
  strokes, chunkCount: chunk, spawns: [[900, 340]], drops: [[400, 1500]], hazards: [], gravity: 1, backdrop: 'mountains', pool: 'normal',
};
