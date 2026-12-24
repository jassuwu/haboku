/**
 * Which traits win? Hard bots with one trait swapped, against normal ones.
 *   bun ladder.ts '{"react":6}' '{"guard":0.9,"parry":0.8}' ...
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { LEVELS } from '../../levels/index.ts';
import { newTally, playRound } from '../../../../scripts/arena-round.ts';
import { HARD } from '../persona.ts';

const N = Number(process.env.N ?? 540);
if (isMainThread) {
  const todo = process.argv.slice(2);
  const next = (): Promise<void> => {
    const v = todo.shift();
    if (v === undefined) return Promise.resolve();
    return new Promise<void>((res) => {
      const w = new Worker(new URL(import.meta.url), { workerData: v });
      w.on('message', (m) => {
        console.log(m);
        res();
      });
      w.on('error', (e) => {
        console.log(v, e);
        res();
      });
    }).then(next);
  };
  await Promise.all([next(), next(), next()]);
} else {
  Object.assign(HARD, JSON.parse(workerData));
  const t = newTally();
  const st = LEVELS.map((l, i) => [l, i] as const).filter(([l]) => l.pool === 'normal' || l.pool === 'final');
  for (let i = 0; i < N; i++) playRound({ level: st[i % st.length][1], seed: 9000 + i, skills: i & 1 ? [2, 1] : [1, 2] }, t);
  parentPort!.postMessage(`${String(workerData).padEnd(46)} hard wins ${((100 * t.skillWins[2]) / (t.skillWins[1] + t.skillWins[2])).toFixed(1)}%   self-falls ${(t.selfFall / t.rounds).toFixed(3)}  parries ${(t.parries / t.rounds).toFixed(2)}`);
}
