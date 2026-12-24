/** Time to learn each stage. */
import { LEVELS } from '../../levels/index.ts';
import { builderOf, navOf } from '../graph.ts';
import { counters } from '../body.ts';
navOf(LEVELS[2]);
let all = 0;
for (const l of LEVELS) {
  counters.steps = 0;
  const b = builderOf(l);
  let worst = 0;
  const t = performance.now();
  for (;;) {
    const s = performance.now();
    const done = b.work(2);
    worst = Math.max(worst, performance.now() - s);
    if (done) break;
  }
  const ms = performance.now() - t;
  all += ms;
  console.log(l.id.padEnd(10), `${ms.toFixed(0)}ms`.padStart(7), `slice ${worst.toFixed(1)}ms`, 'nodes', b.nav!.n, 'edges', b.nav!.to.length, `${(counters.steps / 1000).toFixed(0)}k steps ${((ms * 1e6) / counters.steps).toFixed(0)}ns`);
}
console.log('total', all.toFixed(0));
