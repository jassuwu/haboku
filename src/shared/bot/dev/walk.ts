/** Navigation drill without the sim: send a body from spot to spot and count arrivals and falls. */
import type { World } from '../../types.ts';
import { makeRng } from '../../rng.ts';
import type { LevelDef } from '../../levels/types.ts';
import { LEVELS } from '../../levels/index.ts';
import { newBody, placeBody, stepBody, type Env } from '../body.ts';
import { M } from '../phys.ts';
import { navOf, nodePos } from '../graph.ts';
import { legsTick, makeLegs, senseLegs, setGoal } from '../legs.ts';
import { TRIAL, TRIAL_MOVING } from './level.ts';

function drill(level: LevelDef, trips: number): void {
  let t0 = performance.now();
  const nav = navOf(level);
  const build = performance.now() - t0;
  const kinds = [0, 0, 0, 0];
  for (const k of nav.kind) kinds[k]++;
  const rng = makeRng(5);
  const L = makeLegs(level, rng, 0);
  const w = { tick: 0, levelT: 0, chunks: new Uint8Array(nav.g.n).fill(60), paint: [] } as unknown as World;
  const env: Env = { g: nav.g, w, t: 0, grav: level.gravity, sea: 1e9, seaV: 0, wind: 0, run: M.run };
  const b = newBody();
  const p: any = { x: 0, y: 0, vx: 0, vy: 0, stun: 0, tumble: 0, freeze: 0 };
  let ok = 0;
  let dead = 0;
  let slow = 0;
  let unreachable = 0;
  let ticks = 0;
  const bad: string[] = [];
  t0 = performance.now();
  for (let i = 0; i < trips; i++) {
    const a = Math.floor(rng() * nav.n);
    const z = Math.floor(rng() * nav.n);
    const s = nodePos(nav, a, w.levelT);
    placeBody(b, s.x, s.y, 0, 0, 1);
    L.node = -1;
    L.planT = -1;
    const from = [s.x | 0, s.y | 0];
    let set = false;
    let done = false;
    for (let t = 0; t < 900 && !done; t++) {
      p.x = b.x; p.y = b.y; p.vx = b.vx; p.vy = b.vy; p.onGround = b.ground; p.wall = b.wall; p.coyote = b.coyote; p.jumpBuf = b.buf; p.buttons = b.prev;
      senseLegs(L, w, p);
      if (!set && L.node >= 0) {
        setGoal(L, w, z);
        set = true;
        if (L.dist[L.node] === Infinity) { unreachable++; done = true; break; }
      }
      const btn = legsTick(L, w, p);
      env.t = w.levelT;
      stepBody(b, btn, env);
      w.tick++;
      w.levelT++;
      ticks++;
      if (b.dead) { dead++; done = true; bad.push(`dead ${from} -> ${nav.x[z] | 0},${nav.y[z] | 0}`); }
      if (b.ground && L.node === z) { ok++; done = true; }
    }
    if (!done) { slow++; bad.push(`slow ${from} -> ${nav.x[z] | 0},${nav.y[z] | 0} at ${b.x | 0},${b.y | 0}`); }
  }
  const ms = performance.now() - t0;
  console.log(level.id.padEnd(12), `nodes ${nav.n} edges ${nav.to.length} [${kinds}] build ${build.toFixed(0)}ms | ok ${ok} dead ${dead} slow ${slow} unreach ${unreachable} | ${(ticks / trips).toFixed(0)} t/trip ${((ms * 1000) / ticks).toFixed(1)} us/t` + (process.argv.includes('-v') ? '\n  ' + bad.slice(0, 8).join('\n  ') : ''));
}
const only = process.argv.slice(2).filter((a) => a !== '-v');
for (const l of [TRIAL, TRIAL_MOVING, ...LEVELS]) if (!only.length || only.includes(l.id)) drill(l, 80);
