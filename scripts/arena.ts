/**
 * The bots as a measuring instrument: thousands of headless rounds, one report.
 *
 *   bun scripts/arena.ts                       every stage, mixed party sizes, normal bots
 *   bun scripts/arena.ts --rounds 4000         more of the same
 *   bun scripts/arena.ts --level yama --players 4 --skill 2
 *   bun scripts/arena.ts --duel                skill ladder, down to a stand-in for a first-time player
 *   bun scripts/arena.ts --skills 0,-1         named line-up; -1 is a stand-in for a first-time player
 *   options: --seed N  --workers N  --json  --log (first round, event by event)
 */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism, loadavg } from 'node:os';
import { LEVELS, levelIndex } from '../src/shared/levels/index.ts';
import { navOf, nodeNear } from '../src/shared/bot/graph.ts';
import type { World } from '../src/shared/types.ts';
import { WEAPONS } from '../src/shared/weapons.ts';
import { badSpawns, newTally, merge, playRound, type Job, type Tally } from './arena-round.ts';
import { SUDDEN_DEATH } from '../src/shared/sim/tuning.ts';

if (!isMainThread) {
  const jobs = workerData as Job[];
  const t = newTally();
  const start = performance.now();
  for (const j of jobs) playRound(j, t);
  t.ms = performance.now() - start;
  parentPort!.postMessage(t);
} else {
  await main();
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k: string, d: string) => (args.includes('--' + k) ? args[args.indexOf('--' + k) + 1] : d);
  const flag = (k: string) => args.includes('--' + k);
  const seed = Number(opt('seed', '1'));
  const rounds = Number(opt('rounds', '2000'));
  // Be a good neighbour: take only what is idle, but never less than two.
  const workers = Number(opt('workers', String(Math.max(2, Math.min(6, Math.round(availableParallelism() - loadavg()[0]))))));
  const only = opt('level', '');
  const players = Number(opt('players', '0'));
  const skill = Number(opt('skill', '1'));
  const mix = args.includes('--skills') ? opt('skills', '').split(',').map(Number) : null;

  const stages = LEVELS.map((l, i) => ({ l, i })).filter(({ l }) => (only ? only.split(',').includes(l.id) : l.pool === 'normal' || l.pool === 'final'));
  if (!stages.length) throw new Error('no such stage: ' + only + ', have ' + LEVELS.map((l) => l.id).join(' '));

  if (flag('log')) {
    const t = newTally();
    playRound({ level: stages[0].i, seed, skills: Array(players || 4).fill(skill) }, t, (s) => console.log(s));
    return;
  }

  if (flag('duel')) {
    for (const [a, b] of [[2, 1], [1, 0], [2, 0], [0, -1], [1, -1]]) {
      const jobs: Job[] = [];
      for (let i = 0; i < rounds; i++) {
        const s = stages[i % stages.length];
        jobs.push({ level: s.i, seed: seed + i, skills: i & 1 ? [a, b] : [b, a] });
      }
      const t = await run(jobs, workers);
      const wa = t.skillWins[a];
      const wb = b < 0 ? t.noviceWins : t.skillWins[b];
      console.log(`skill ${a} v ${b < 0 ? 'novice' : b}: ${pct(wa, wa + wb)} v ${pct(wb, wa + wb)}  (${wa}-${wb}, ${t.draws} draws)`);
    }
    return;
  }

  const jobs: Job[] = [];
  const sizes = players ? [players] : [2, 3, 4, 4, 5, 6];
  for (let i = 0; i < rounds; i++) {
    const s = stages[i % stages.length];
    jobs.push({ level: s.i, seed: seed + i, skills: mix ? (i & 1 ? mix : [...mix].reverse()) : Array(sizes[Math.floor(i / stages.length) % sizes.length]).fill(skill) });
  }
  const t0 = performance.now();
  const t = await run(jobs, workers);
  if (flag('json')) console.log(JSON.stringify(t));
  else report(t, (performance.now() - t0) / 1000, workers);
}

async function run(jobs: Job[], workers: number): Promise<Tally> {
  const total = newTally();
  const parts: Job[][] = Array.from({ length: Math.min(workers, jobs.length) }, () => []);
  jobs.forEach((j, i) => parts[Math.floor(i / 8) % parts.length].push(j));
  await Promise.all(
    parts.map(
      (p) =>
        new Promise<void>((res, rej) => {
          const w = new Worker(new URL(import.meta.url), { workerData: p });
          w.on('message', (t: Tally) => {
            merge(total, t);
            res();
          });
          w.on('error', rej);
        }),
    ),
  );
  return total;
}

function pct(a: number, b: number): string {
  return b ? ((100 * a) / b).toFixed(1) + '%' : '-';
}

function q(a: number[], f: number): number {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(f * s.length))];
}
function sec(t: number): string {
  return (t / 60).toFixed(1).padStart(5);
}

function report(t: Tally, wall: number, workers: number) {
  const n = t.rounds;
  const line = (s = '') => console.log(s);
  line(`${n} rounds, ${t.ticks} ticks in ${wall.toFixed(1)}s on ${workers} threads  (${((t.ticks / t.ms) * 1000).toFixed(0)} ticks/s per thread; bots ${((t.thinkMs * 1000) / Math.max(1, t.thinks)).toFixed(1)} us per think, worst ${t.worstThink.toFixed(1)} ms)`);
  line();
  line(`round length  p5 ${sec(q(t.len, 0.05))}  p25 ${sec(q(t.len, 0.25))}  median ${sec(q(t.len, 0.5))}  p75 ${sec(q(t.len, 0.75))}  p95 ${sec(q(t.len, 0.95))} s`);
  line(`under 6 s ${pct(t.len.filter((x) => x < 360).length, n)}   15-45 s ${pct(t.len.filter((x) => x >= 900 && x <= 2700).length, n)}   into sudden death ${pct(t.len.filter((x) => x > SUDDEN_DEATH).length, n)}   nobody won ${pct(t.draws, n)}   never ended ${t.endless}`);
  line();
  const deaths = sum(t.cause);
  line(`deaths ${deaths} (${(deaths / n).toFixed(2)} per round), by cause:`);
  const names = ['?', 'punch', 'kick', 'slash', 'pierce', 'shot', 'blast', 'burn', 'shock', 'fall', 'thrown', 'dragon', 'deadly', 'drown', 'crush', 'hook'];
  line('  ' + t.cause.map((v, i) => [names[i], v] as const).filter((e) => e[1]).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v, deaths)}`).join('   '));
  line(`  nobody else to blame: ${pct(t.selfFall, deaths)} walked/jumped off,  ${pct(t.selfHit, deaths)} own weapon,  ${pct(t.stageKill, deaths)} stage`);
  line();
  line('weapon      picked  kills  kill%  kills/pick  share/pick');
  const kills = sum(t.weaponKills);
  const picks = sum(t.weaponPicks);
  const byKills = WEAPONS.map((w) => w.id).sort((a, b) => t.weaponKills[b] - t.weaponKills[a]);
  for (const id of byKills) {
    const w = WEAPONS[id];
    const k = t.weaponKills[id];
    const pk = t.weaponPicks[id];
    const rel = id && kills && picks ? k / (kills - t.weaponKills[0]) / (pk / picks) : NaN;
    line(`  ${w.kanji} ${w.name.padEnd(11)}${String(pk).padStart(6)} ${String(k).padStart(6)} ${pct(k, kills).padStart(6)} ${(id ? (k / Math.max(1, pk)).toFixed(2) : '-').padStart(9)} ${(Number.isNaN(rel) ? '-' : rel.toFixed(2)).padStart(10)}`);
  }
  line(`  thrown weapons took ${pct(t.thrownKills, kills)} of kills`);
  line();
  line('win share by spawn index (relative to a fair share):  ' + t.spawnWins.map((v, i) => (t.spawnFair[i] ? `#${i} ${(v / t.spawnFair[i]).toFixed(2)}` : '')).filter(Boolean).join('  '));
  line('by persona:  ' + Object.entries(t.persona).sort().map(([k, v]) => `${k} ${(v.wins / Math.max(0.001, v.fair)).toFixed(2)}`).join('  '));
  line();
  line('stage         n   median   p5    p95   <6s   >40s  draw   self-fall/round  ring-out%  worst spawn  chunks lost');
  for (const [id, s] of Object.entries(t.stages)) {
    const l = LEVELS[levelIndex(id)];
    const worst = s.spawnFair.map((f, i) => (f > 4 ? s.spawnWins[i] / f : 1)).reduce((m, v, i, a) => (Math.abs(v - 1) > Math.abs(a[m] - 1) ? i : m), 0);
    const wv = s.spawnFair[worst] ? s.spawnWins[worst] / s.spawnFair[worst] : 1;
    line(
      `${l.kanji} ${id.padEnd(9)} ${String(s.len.length).padStart(4)}  ${sec(q(s.len, 0.5))}  ${sec(q(s.len, 0.05))}  ${sec(q(s.len, 0.95))}  ${pct(s.len.filter((x) => x < 360).length, s.len.length).padStart(5)}  ${pct(s.len.filter((x) => x > 2400).length, s.len.length).padStart(5)}  ${pct(s.draws, s.len.length).padStart(5)}  ${(s.selfFall / s.len.length).toFixed(2).padStart(10)}  ${pct(s.falls, s.deaths).padStart(12)}   #${worst} ${wv.toFixed(2)}   ${((100 * s.lost) / s.len.length).toFixed(0).padStart(6)}%`,
    );
  }
  line();
  line(`parries ${(t.parries / n).toFixed(2)}/round   blocks ${(t.blocks / n).toFixed(2)}/round   stuck spells ${t.stuck} (${t.stuckWhere.slice(0, Number(process.env.STUCK ?? 6)).join('; ')})`);
  const bad = Object.keys(t.stages).map((id) => [id, badSpawns(levelIndex(id))] as const).filter((e) => e[1].length);
  line(`spawns without ground: ${bad.map(([id, l]) => id + ' ' + l.join(', ')).join('; ') || 'none'}`);
  const cut = Object.keys(t.stages).map((id) => [id, traps(levelIndex(id))] as const).filter((e) => e[1]);
  line(`ground with no way back: ${cut.map(([id, l]) => id + ' ' + l).join('; ') || 'none'}`);
  line(`trouble: ${t.nan} NaN, ${t.lost} out of world, ${t.errors.length} errors ${t.errors.slice(0, 4).join(' | ')}`);
}

/** Traps: ground somebody can end up on from a spawn, without a way back to every other spawn. */
function traps(level: number): string {
  const l = LEVELS[level];
  const nav = navOf(l);
  const n = nav.n;
  const w = { chunks: new Uint8Array(l.chunkCount).fill(255), levelT: 0, paint: [] } as unknown as World;
  const from = l.spawns.map((q) => nodeNear(nav, w, q[0], q[1] - 46, -9, 120)).filter((a) => a >= 0);
  const out: string[] = [];
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (!from.some((a) => nav.reach[a * n + i]) || from.every((a) => nav.reach[i * n + a])) continue;
    count++;
    if (out.length < 3) out.push(`${nav.x[i] | 0},${(nav.y[i] + 46) | 0}`);
  }
  return count ? `${count} of ${n} spots (${out.join(' ')})` : '';
}

function sum(a: number[]): number {
  return a.reduce((x, y) => x + y, 0);
}
