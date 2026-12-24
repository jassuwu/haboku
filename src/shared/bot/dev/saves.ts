/** When a bot sees no way to live from mid-air, how often does it live anyway, and what was it holding? */
import { LEVELS } from '../../levels/index.ts';
import { step } from '../../sim/index.ts';
import type { Input } from '../../types.ts';
import { WEAPONS } from '../../weapons.ts';
import { openingOn } from '../../../../scripts/arena-round.ts';
import { makeBot, type Brain } from '../index.ts';
const skill = Number(process.argv[2] ?? 1);
const N = Number(process.argv[3] ?? 500);
const tries = Array(14).fill(0);
const lived = Array(14).fill(0);
const st = LEVELS.map((l, i) => [l, i] as const).filter(([l]) => l.pool === 'normal');
for (let r = 0; r < N; r++) {
  const w = openingOn(st[r % st.length][1], 500 + r, 4);
  const bots = [0, 1, 2, 3].map((i) => makeBot(i, skill, r * 131 + i) as Brain);
  const inp: Input[] = [];
  const open: ({ t: number; w: number } | null)[] = [null, null, null, null];
  for (let t = 0; t < 4000 && w.phase < 3; t++) {
    for (let i = 0; i < 4; i++) inp[i] = bots[i].think(w);
    step(w, inp);
    for (let i = 0; i < 4; i++) {
      const p = w.players[i];
      const L = bots[i].legs;
      const o = open[i];
      if (o) {
        if (!p.alive) open[i] = null;
        else if (p.onGround) {
          lived[o.w]++;
          open[i] = null;
        }
      } else if (p.alive && L && L.doomed && !p.onGround) {
        open[i] = { t: w.tick, w: p.ammo > 0 ? p.weapon : 0 };
        tries[open[i]!.w]++;
      }
    }
  }
}
console.log(WEAPONS.filter((x) => tries[x.id]).map((x) => `${x.kanji} ${lived[x.id]}/${tries[x.id]} ${((100 * lived[x.id]) / tries[x.id]).toFixed(0)}%`).join('   '));
