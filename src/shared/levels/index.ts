import type { LevelDef } from './types.ts';
import * as duels from './stages/duels.ts';
import * as finals from './stages/finals.ts';
import * as houses from './stages/houses.ts';
import * as living from './stages/living.ts';
import * as rooms from './stages/rooms.ts';

export type * from './types.ts';

export const LEVELS: LevelDef[] = [rooms, duels, houses, living, finals].flatMap((m) => Object.values(m));

const byId = new Map(LEVELS.map((l, i) => [l.id, i]));

/** Index of a stage by id, or -1. */
export function levelIndex(id: string): number {
  return byId.get(id) ?? -1;
}
