/**
 * What happens to somebody who has not found the keys yet? Starts real rounds, touches nothing,
 * and reports who dies within the first seconds.
 *   node dev/levels.idle.ts [id…]
 */
import { LEVELS } from '../src/shared/levels/index.ts';
import { addPlayer, createWorld, startMatch, step } from '../src/shared/sim/index.ts';
import { Ev, HitKind, Phase, type SimEvent } from '../src/shared/types.ts';

/** Six seconds after 始. */
export const GRACE = 360;

export interface Loss {
  n: number;
  seed: number;
  /** Which of the stage's spawns they were given. */
  spawn: number;
  /** Ticks after 始. */
  t: number;
  how: string;
  x: number;
  y: number;
}

/** Seeds whose first round is on this stage, so that the stage and the places are picked as in a real match. */
function* seedsFor(index: number, n: number) {
  for (let seed = 1; seed < 20000; seed++) {
    const w = createWorld({ seed });
    for (let i = 0; i < n; i++) addPlayer(w, i);
    startMatch(w);
    if (w.level === index) yield { seed, w };
  }
}

export function idle(index: number, n: number, rounds: number, grace = GRACE): Loss[] {
  const { spawns } = LEVELS[index]!;
  const lost: Loss[] = [];
  let k = 0;
  for (const { seed, w } of seedsFor(index, n)) {
    if (k++ === rounds) return lost;
    const at = w.players.map((p) => spawns.reduce((b, s, i) => (Math.hypot(s[0] - p.x, s[1] - p.y) < Math.hypot(spawns[b]![0] - p.x, spawns[b]![1] - p.y) ? i : b), 0));
    const out: SimEvent[] = [];
    while (w.phase === Phase.Intro) step(w, [], out);
    for (let t = 1; t <= grace; t++) {
      out.length = 0;
      step(w, [], out);
      for (const e of out) if (e.t === Ev.Death) lost.push({ n, seed, spawn: at[e.b]!, t, how: Object.entries(HitKind).find(([, v]) => v === e.k)?.[0] ?? String(e.k), x: Math.round(e.x), y: Math.round(e.y) });
      if (w.phase !== Phase.Fight) break;
    }
  }
  return lost;
}

if (process.argv[1]?.endsWith('levels.idle.ts')) {
  const ids = process.argv.slice(2);
  LEVELS.forEach((l, i) => {
    if (l.pool !== 'normal' || (ids.length && !ids.includes(l.id))) return;
    const bad = [2, 3, 6].map((n) => ({ n, lost: idle(i, n, 8) }));
    const say = bad.filter((b) => b.lost.length).map((b) => {
      const by = new Map<string, number[]>();
      for (const d of b.lost) by.set(`S${d.spawn} ${d.how}`, [...(by.get(`S${d.spawn} ${d.how}`) ?? []), d.t]);
      return `  n=${b.n}: ` + [...by].map(([k, ts]) => `${k} ×${ts.length} from ${(Math.min(...ts) / 60).toFixed(1)}s`).join(', ');
    });
    console.log(`${l.kanji} ${l.id}: ${say.length ? '\n' + say.join('\n') : 'ok'}`);
  });
}
