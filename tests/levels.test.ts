import { describe, expect, it } from 'vitest';
import { ARENA_H, ARENA_W, BODY_H, BODY_R, CHUNK_LEN, MAX_CHUNKS, MAX_PLAYERS } from '../src/shared/constants.ts';
import { glyph } from '../src/shared/kanji/index.ts';
import { LEVELS, levelIndex } from '../src/shared/levels/index.ts';
import { applyPose, strokePose } from '../src/shared/levels/motion.ts';
import type { LevelDef } from '../src/shared/levels/types.ts';
import { Mat } from '../src/shared/types.ts';

/** Gap between a body standing with its feet at (x, foot) and the nearest ink the filter lets through. */
function gap(l: LevelDef, x: number, foot: number, use: (mat: number) => boolean, feetOnly = false): number {
  const pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };
  const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
  const bottom = foot - BODY_R, top = feetOnly ? bottom : foot - BODY_H + BODY_R;
  let best = Infinity;
  for (const s of l.strokes) {
    if (!use(s.mat)) continue;
    strokePose(s.motion, 0, pose);
    for (let i = 0; i + 5 < s.pts.length; i += 3) {
      applyPose(pose, s.pts[i]!, s.pts[i + 1]!, a);
      applyPose(pose, s.pts[i + 3]!, s.pts[i + 4]!, b);
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t, r = s.pts[i + 2]! + (s.pts[i + 5]! - s.pts[i + 2]!) * t;
        const dy = py < top ? top - py : py > bottom ? py - bottom : 0;
        best = Math.min(best, Math.hypot(px - x, dy) - r - BODY_R);
      }
    }
  }
  return best;
}
const solid = (m: number): boolean => m !== Mat.OneWay;
const ground = (m: number): boolean => m !== Mat.Deadly;

describe('levels', () => {
  it('has a full rotation', () => {
    const count = (p: string): number => LEVELS.filter((l) => l.pool === p).length;
    expect(count('normal')).toBeGreaterThanOrEqual(18);
    expect(count('final')).toBeGreaterThanOrEqual(2);
    expect(count('title')).toBe(1);
    expect(count('lobby')).toBe(1);
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(LEVELS.length);
    LEVELS.forEach((l, i) => expect(levelIndex(l.id)).toBe(i));
    expect(levelIndex('nope')).toBe(-1);
  });

  describe.each(LEVELS.map((l) => [`${l.kanji} ${l.id}`, l] as const))('%s', (_, l) => {
    it('is well-formed', () => {
      let next = 0;
      for (const s of l.strokes) {
        expect(s.pts.length % 3).toBe(0);
        expect(s.pts.length).toBeGreaterThanOrEqual(6);
        expect(s.chunk0).toBe(next);
        next += s.pts.length / 3 - 1;
        expect(s.hp).toBeGreaterThan(0);
        expect(s.hp).toBeLessThanOrEqual(255);
        for (let i = 0; i < s.pts.length; i += 3) {
          expect(s.pts[i]).toBeGreaterThanOrEqual(0);
          expect(s.pts[i]).toBeLessThanOrEqual(ARENA_W);
          expect(s.pts[i + 1]).toBeGreaterThanOrEqual(0);
          // River stakes and hulls stand in the water below the frame.
          expect(s.pts[i + 1]).toBeLessThanOrEqual(l.hazards.length ? ARENA_H + 120 : ARENA_H);
          expect(s.pts[i + 2]).toBeGreaterThanOrEqual(5);
          expect(s.pts[i + 2]).toBeLessThanOrEqual(52);
          if (!i) continue;
          const d = Math.hypot(s.pts[i]! - s.pts[i - 3]!, s.pts[i + 1]! - s.pts[i - 2]!);
          expect(d).toBeGreaterThan(CHUNK_LEN * 0.6);
          expect(d).toBeLessThan(CHUNK_LEN * 1.5);
        }
      }
      expect(l.chunkCount).toBe(next);
      expect(l.chunkCount).toBeLessThanOrEqual(MAX_CHUNKS);
    });

    it('starts everybody on solid ground with room to jump', () => {
      expect(l.spawns.length).toBeGreaterThanOrEqual(MAX_PLAYERS);
      l.spawns.forEach(([x, y], i) => {
        const at = `spawn ${i} at ${x},${y}`;
        expect(gap(l, x, y - 1, ground, true), `${at}: floating`).toBeLessThan(6);
        expect(gap(l, x, y - 1, solid), `${at}: inside ink`).toBeGreaterThan(-2);
        expect(gap(l, x, y - 60, solid), `${at}: no headroom`).toBeGreaterThan(0);
        expect(gap(l, x, y - 1, (m) => m === Mat.Deadly), `${at}: next to deadly ink`).toBeGreaterThan(60);
        for (const [x2, y2] of l.spawns.slice(0, i)) expect(Math.hypot(x - x2, y - y2), `${at}: crowded`).toBeGreaterThan(58);
      });
      for (const [a, b] of l.drops) {
        expect(a).toBeLessThan(b);
        expect(a).toBeGreaterThan(100);
        expect(b).toBeLessThan(ARENA_W - 100);
      }
    });

    it('can be brushed: name, haiku and all', () => {
      for (const ch of l.kanji + l.haiku.jp.join('')) expect(glyph(ch), ch).toBeDefined();
    });
  });
});
