/** Follow one bot's thoughts: bun trace.ts <level> <seed> <slot> <from s> <to s> [players] [skill] [every] */
import { levelIndex } from '../../levels/index.ts';
import { step } from '../../sim/index.ts';
import type { Input } from '../../types.ts';
import { openingOn } from '../../../../scripts/arena-round.ts';
import { makeBot, type Brain } from '../index.ts';
const [lv, seed, slot, a, b, n = '4', skill = '1', every = '10'] = process.argv.slice(2);
const w = openingOn(levelIndex(lv), +seed, +n);
const bots = Array.from({ length: +n }, (_, i) => makeBot(i, +skill, +seed * 131 + i) as Brain);
const inp: Input[] = [];
const modes = ['idle', 'fetch', 'fight', 'escape', 'hide', 'gloat'];
while (w.phase < 3 && w.levelT < +b * 60) {
  for (let i = 0; i < +n; i++) inp[i] = bots[i].think(w);
  const p = w.players[+slot];
  if (w.levelT >= +a * 60 && w.tick % +every === 0 && p.alive) {
    const L = bots[+slot].legs!;
    const g = L.goal;
    const e = L.edge;
    const N = L.nav;
    console.log(
      `${(w.levelT / 60).toFixed(2)} ${modes[bots[+slot].mode]}->${bots[+slot].target} at ${p.x | 0},${p.y | 0} v ${p.vx | 0},${p.vy | 0} ${p.onGround ? 'G' : 'air'} btn ${inp[+slot].buttons} node ${L.node} goal ${g}(${g >= 0 ? [N.x[g] | 0, N.y[g] | 0] : ''}) dist ${L.node >= 0 ? L.dist[L.node].toFixed(0) : '-'} edge ${e >= 0 ? `${['walk', 'drop', 'jump', 'ride'][N.kind[e]]}->${N.to[e]}(${N.x[N.to[e]] | 0},${N.y[N.to[e]] | 0})` : '-'} plan ${L.planT} try ${L.tryI}/${L.tryWait} free ${L.free} dir ${L.dir} risk ${L.node >= 0 ? L.risk[L.node].toFixed(0) : ''} doomed ${L.doomed} wpn ${p.weapon}/${p.ammo}`,
    );
  }
  step(w, inp);
}
