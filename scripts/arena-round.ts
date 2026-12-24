/** One headless round and what there is to count about it. */
import { makeBot } from '../src/shared/bot/index.ts';
import type { Brain } from '../src/shared/bot/index.ts';
import { makeNovice } from './arena-novice.ts';
import { LEVELS } from '../src/shared/levels/index.ts';
import { addPlayer, createWorld, startMatch, step } from '../src/shared/sim/index.ts';
import { Ev, HitKind, P, Phase, W, type Input, type SimEvent, type World } from '../src/shared/types.ts';

export interface Job {
  level: number;
  seed: number;
  skills: number[];
}

export interface StageTally {
  len: number[];
  draws: number;
  deaths: number;
  falls: number;
  selfFall: number;
  lost: number;
  spawnWins: number[];
  spawnFair: number[];
}

export interface Tally {
  rounds: number;
  ticks: number;
  ms: number;
  thinkMs: number;
  thinks: number;
  worstThink: number;
  len: number[];
  draws: number;
  endless: number;
  cause: number[];
  selfFall: number;
  selfHit: number;
  stageKill: number;
  weaponPicks: number[];
  weaponKills: number[];
  thrownKills: number;
  spawnWins: number[];
  spawnFair: number[];
  skillWins: number[];
  noviceWins: number;
  persona: Record<string, { wins: number; fair: number }>;
  stages: Record<string, StageTally>;
  parries: number;
  blocks: number;
  stuck: number;
  stuckWhere: string[];
  nan: number;
  lost: number;
  errors: string[];
}

const zeros = (n: number) => Array<number>(n).fill(0);
export const newTally = (): Tally => ({
  rounds: 0, ticks: 0, ms: 0, thinkMs: 0, thinks: 0, worstThink: 0, len: [], draws: 0, endless: 0, cause: zeros(16),
  selfFall: 0, selfHit: 0, stageKill: 0, weaponPicks: zeros(14), weaponKills: zeros(14), thrownKills: 0,
  spawnWins: zeros(6), spawnFair: zeros(6), skillWins: zeros(3), noviceWins: 0, persona: {}, stages: {}, parries: 0, blocks: 0,
  stuck: 0, stuckWhere: [], nan: 0, lost: 0, errors: [],
});
const newStage = (): StageTally => ({ len: [], draws: 0, deaths: 0, falls: 0, selfFall: 0, lost: 0, spawnWins: zeros(6), spawnFair: zeros(6) });

export function merge(a: Tally, b: Tally): void {
  mergeAny(a as unknown as Record<string, unknown>, b as unknown as Record<string, unknown>);
}
function mergeAny(a: Record<string, unknown>, b: Record<string, unknown>): void {
  for (const k of Object.keys(b)) {
    const v = b[k];
    if (typeof v === 'number') a[k] = k === 'worstThink' ? Math.max((a[k] as number) ?? 0, v) : ((a[k] as number) ?? 0) + v;
    else if (Array.isArray(v)) {
      const t = (a[k] ??= []) as unknown[];
      if (k === 'len' || k === 'errors' || k === 'stuckWhere') t.push(...v);
      else v.forEach((x, i) => (t[i] = ((t[i] as number) ?? 0) + x));
    } else mergeAny((a[k] ??= {}) as Record<string, unknown>, v as Record<string, unknown>);
  }
}

/** A fresh match whose first stage is the wanted one. */
export function openingOn(level: number, seed: number, players: number): World {
  const final = LEVELS[level].pool === 'final';
  for (let k = 0; k < 4000; k++) {
    const w = createWorld({ seed: seed * 4099 + k * 31, target: final ? 1 : 5 });
    for (let i = 0; i < players; i++) addPlayer(w, i);
    startMatch(w);
    if (w.level === level) return w;
  }
  throw new Error('stage never picked: ' + LEVELS[level].id);
}

/** Spawns that do not have ground under them. Everybody stands still for a second and is looked at. */
export function badSpawns(level: number): string[] {
  const out: string[] = [];
  const lv = LEVELS[level];
  for (let i = 0; i < lv.spawns.length; i++) {
    const w = createWorld({ seed: 1, level });
    addPlayer(w, 0);
    const p = w.players[0];
    p.x = lv.spawns[i][0];
    p.y = lv.spawns[i][1] - 46.5;
    p.vx = p.vy = 0;
    p.inv = 0;
    const y = p.y;
    for (let t = 0; t < 24 && p.alive; t++) step(w, []);
    if (!p.alive || !p.onGround) out.push(`#${i} falls`);
    else if (p.y - y > 60) out.push(`#${i} drops ${(p.y - y) | 0}`);
  }
  return out;
}

/** Job skill -1: a stand-in for a first-time player. */
const novice = (slot: number, seed: number): Brain =>
  Object.assign(makeNovice(slot, seed), { persona: { name: 'novice' }, mode: 0, stuck: 0, target: -1, legs: null }) as unknown as Brain;

/** Longest a round may take before it counts as never ending. */
const LIMIT = 60 * 110;

export function playRound(job: Job, t: Tally, log?: (s: string) => void): void {
  const n = job.skills.length;
  const lv = LEVELS[job.level];
  const w = openingOn(job.level, job.seed, n);
  const bots = job.skills.map((s, i) => (s < 0 ? novice(i, job.seed) : (makeBot(i, s, job.seed * 131 + i) as Brain)));
  const st = (t.stages[lv.id] ??= newStage());
  const inputs: Input[] = [];
  const ev: SimEvent[] = [];
  // Which spawn everybody got: nearest one to where they stand.
  const spawn = zeros(n);
  for (let i = 0; i < n; i++) {
    let bd = Infinity;
    lv.spawns.forEach((s, k) => {
      const d = Math.hypot(w.players[i].x - s[0], w.players[i].y + 46 - s[1]);
      if (d < bd) {
        bd = d;
        spawn[i] = k;
      }
    });
  }
  /** What last touched each fighter: weapon id, or 100 + weapon id when thrown. */
  const by = zeros(6);
  const ink = w.chunks.reduce((a, b) => a + (b ? 1 : 0), 0);
  let parked = zeros(n);
  const px = zeros(n);
  const py = zeros(n);
  let ticks = 0;
  try {
    for (; ticks < LIMIT; ticks++) {
      if (w.phase === Phase.RoundEnd || w.phase === Phase.MatchEnd) break;
      const t0 = performance.now();
      for (let i = 0; i < n; i++) inputs[i] = bots[i].think(w);
      const dt = performance.now() - t0;
      if (w.phase === Phase.Fight) {
        t.thinkMs += dt;
        t.thinks += n;
        if (dt > t.worstThink) t.worstThink = dt;
      }
      ev.length = 0;
      const held = w.players.map((p) => p.weapon);
      const thrown = w.projectiles.filter((p) => p.kind === P.Thrown).map((p) => [p.owner, p.a]);
      step(w, inputs, ev);
      for (const e of ev) {
        if (e.t === Ev.PickUp) t.weaponPicks[e.k]++;
        else if (e.t === Ev.Parry) t.parries++;
        else if (e.t === Ev.Block) t.blocks++;
        if (e.t === Ev.Hit || e.t === Ev.Block || e.t === Ev.Death) {
          if (e.a >= 0 && e.a !== e.b) {
            const c = causeOf(e.k, held[e.a], thrown.find((q) => q[0] === e.a)?.[1] ?? 0);
            if (c >= 0) by[e.b] = c;
          }
        }
        if (log && e.t !== Ev.Land && e.t !== Ev.Jump) log(`${(w.levelT / 60).toFixed(2)}s ${evName(e.t)} a${e.a} b${e.b} k${e.k} v${e.v.toFixed(0)} @${e.x | 0},${e.y | 0}`);
        if (e.t !== Ev.Death) continue;
        t.cause[e.k]++;
        st.deaths++;
        const ring = e.k === HitKind.Fall || e.k === HitKind.Drown || e.k === HitKind.Deadly;
        if (ring) st.falls++;
        if (e.a >= 0 && e.a !== e.b) {
          t.weaponKills[by[e.b] % 100]++;
          if (by[e.b] >= 100) t.thrownKills++;
        } else if (ring) {
          t.selfFall++;
          st.selfFall++;
          if (log) log(`   ^ fell alone: persona ${bots[e.b].persona.name}, mode ${bots[e.b].mode}`);
        } else if (e.k === HitKind.Blast || e.k === HitKind.Dragon) t.selfHit++;
        else t.stageKill++;
      }
      if (w.phase !== Phase.Fight) continue;
      for (let i = 0; i < n; i++) {
        const p = w.players[i];
        if (!p.alive) continue;
        if (!Number.isFinite(p.x + p.y + p.vx + p.vy + p.aim + p.hp)) {
          t.nan++;
          throw new Error(`NaN in slot ${i} tick ${w.tick} on ${lv.id} seed ${job.seed}`);
        }
        if (Math.abs(p.x) > 6000 || Math.abs(p.y) > 6000) t.lost++;
        if (Math.abs(p.x - px[i]) > 40 || Math.abs(p.y - py[i]) > 40) {
          px[i] = p.x;
          py[i] = p.y;
          parked[i] = 0;
        } else if (++parked[i] === 480) {
          t.stuck++;
          t.stuckWhere.push(`${lv.id} ${p.x | 0},${p.y | 0} seed ${job.seed} slot ${i} n ${n} at ${(w.levelT / 60) | 0}s mode ${bots[i].mode}`);
        }
      }
    }
  } catch (e) {
    t.errors.push(`${lv.id} seed ${job.seed}: ${(e as Error).stack?.split('\n').slice(0, 3).join(' ')}`);
    return;
  }
  const len = w.levelT;
  t.rounds++;
  t.ticks += ticks;
  if (ticks >= LIMIT) t.endless++;
  t.len.push(len);
  st.len.push(len);
  st.lost += 1 - w.chunks.reduce((a, b) => a + (b ? 1 : 0), 0) / Math.max(1, ink);
  const win = w.winner;
  if (win < 0) {
    t.draws++;
    st.draws++;
  } else {
    t.spawnWins[spawn[win]]++;
    st.spawnWins[spawn[win]]++;
    if (job.skills[win] < 0) t.noviceWins++;
    else t.skillWins[job.skills[win]]++;
    (t.persona[bots[win].persona.name] ??= { wins: 0, fair: 0 }).wins++;
    for (let i = 0; i < n; i++) {
      t.spawnFair[spawn[i]] += 1 / n;
      st.spawnFair[spawn[i]] += 1 / n;
      (t.persona[bots[i].persona.name] ??= { wins: 0, fair: 0 }).fair += 1 / n;
    }
  }
  if (log) log(`winner ${win} after ${(len / 60).toFixed(1)}s`);
}

/** Which weapon a hit of this kind came from, given what the attacker holds now. */
function causeOf(kind: number, held: number, thrown: number): number {
  switch (kind) {
    case HitKind.Punch:
      return held === W.Kaze || held === W.Fude ? held : W.None;
    case HitKind.Kick:
      return W.None;
    case HitKind.Slash:
      return W.Katana;
    case HitKind.Shot:
      return W.Teppo;
    case HitKind.Blast:
      return W.Bakudan;
    case HitKind.Burn:
      return W.Hi;
    case HitKind.Shock:
      return W.Kaminari;
    case HitKind.Dragon:
      return W.Ryu;
    case HitKind.Hook:
      return W.Kusari;
    case HitKind.Thrown:
      return 100 + thrown;
    case HitKind.Pierce:
      return held === W.Yari || held === W.Yumi || held === W.Dokyu || held === W.Shuriken ? held : W.Yumi;
  }
  return -1;
}

const evNames = Object.fromEntries(Object.entries(Ev).map(([k, v]) => [v, k]));
const evName = (t: number) => evNames[t] ?? String(t);
