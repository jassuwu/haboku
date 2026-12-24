/** How far does the bots' look-ahead stray from the real sim? Random inputs, compared after N ticks. */
import { LEVELS } from '../../levels/index.ts';
import { makeRng } from '../../rng.ts';
import { addPlayer, createWorld, step } from '../../sim/index.ts';
import { Btn, Phase, type World } from '../../types.ts';
import { bodyFrom, newBody, stepBody, type Env } from '../body.ts';
import { geoOf } from '../geo.ts';
import { navOf, nodePos } from '../graph.ts';
import { M } from '../phys.ts';

const rng = makeRng(3);
for (let li = 0; li < LEVELS.length; li++) {
  const lv = LEVELS[li];
  const nav = navOf(lv);
  if (!nav.n) continue;
  const errs: number[] = [];
  let state = 0;
  let total = 0;
  let worst = '';
  let wd = 0;
  for (let trial = 0; trial < 60; trial++) {
    const w: World = createWorld({ seed: trial + 1, level: li });
    addPlayer(w, 0);
    w.phase = Phase.Lobby;
    const p = w.players[0];
    p.inv = 1e9;
    w.levelT = Math.floor(rng() * 600);
    const n = Math.floor(rng() * nav.n);
    const at = nodePos(nav, n, w.levelT);
    p.x = at.x;
    p.y = at.y;
    p.vx = p.vy = 0;
    for (let i = 0; i < 6; i++) step(w, [{ buttons: 0, aim: 0 }]);
    if (!p.onGround) continue;
    const env: Env = { g: geoOf(lv), w, t: w.levelT, grav: lv.gravity, sea: 1e9, seaV: 0, wind: 0, run: M.runBare };
    const b = bodyFrom(newBody(), p, geoOf(lv));
    const x0 = p.x | 0;
    const y0 = p.y | 0;
    const d1 = rng() < 0.5 ? Btn.Left : Btn.Right;
    const d2 = rng() < 0.3 ? 0 : rng() < 0.5 ? Btn.Left : Btn.Right;
    const jump = rng() < 0.75 ? 2 + Math.floor(rng() * 28) : 0;
    const at0 = Math.floor(rng() * 10);
    const turn = 8 + Math.floor(rng() * 20);
    for (let t = 0; t < 45; t++) {
      let btn = t < turn ? d1 : d2;
      if (jump && t >= at0 && t < at0 + jump) btn |= Btn.Jump;
      step(w, [{ buttons: btn, aim: 0 }]);
      stepBody(b, btn, env);
      if (!p.alive || b.dead) break;
    }
    if (!p.alive || b.dead) continue;
    const d = Math.hypot(p.x - b.x, p.y - b.y);
    errs.push(d);
    total++;
    if (!!p.onGround === !!b.ground) state++;
    if (d > wd) {
      wd = d;
      worst = `${x0},${y0} d${d1}>${d2}@${turn} j${jump}@${at0}: sim ${p.x | 0},${p.y | 0} bot ${b.x | 0},${b.y | 0}`;
    }
  }
  errs.sort((a, b) => a - b);
  console.log(`${lv.id.padEnd(10)} n ${total} median ${errs[total >> 1]?.toFixed(1)} p90 ${errs[Math.floor(total * 0.9)]?.toFixed(1)} ground agrees ${((100 * state) / total).toFixed(0)}%  worst ${worst}`);
}
