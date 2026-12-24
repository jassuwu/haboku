/**
 * Prints how the numbers in sim/tuning.ts turn out on paper: jump arcs, stopping distances, how far
 * every weapon throws you, how long you are helpless, and how many hits a life is worth.
 *   bun scripts/sim-trace.ts [jump|move|knock|recoil|kill|perf]
 */
import { step } from '../src/shared/sim/index.ts';
import { Act, Btn, Ev, W, type SimEvent, type World } from '../src/shared/types.ts';
import { WEAPONS } from '../src/shared/weapons.ts';
import { arena, FLOOR, makeLevel, masher, put, run } from '../tests/sim.helpers.ts';

const only = process.argv[2];
const flat = makeLevel([FLOOR]);
const f = (n: number, d = 0) => n.toFixed(d).padStart(6);
const section = (name: string, fn: () => void) => {
  if (only && only !== name) return;
  console.log('\n== ' + name);
  fn();
};
const solo = (x = 960) => {
  const w = arena(flat, 1);
  put(w.players[0]!, x, 782);
  run(w, 3);
  return w;
};

section('jump', () => {
  for (const [name, hold, dir] of [['tap', 3, 0], ['half', 10, 0], ['full', 60, 0], ['running', 60, 1]] as const) {
    const w = solo(300);
    const p = w.players[0]!;
    if (dir) run(w, 20, [{ buttons: Btn.Right, aim: 0 }]);
    const x0 = p.x;
    const y0 = p.y;
    let top = 0;
    let air = 0;
    const arc: string[] = [];
    for (let t = 0; t < 120; t++) {
      step(w, [{ buttons: (t < hold ? Btn.Jump : 0) | (dir ? Btn.Right : 0), aim: 0 }]);
      top = Math.max(top, y0 - p.y);
      if (t % 4 === 0) arc.push((y0 - p.y).toFixed(0));
      if (p.onGround) break;
      air++;
    }
    console.log(name.padEnd(8), 'height', f(top), 'air ticks', f(air), 'distance', f(p.x - x0), ' ', arc.join(' '));
  }
});

section('move', () => {
  const w = solo(200);
  const p = w.players[0]!;
  let t = 0;
  while (Math.abs(p.vx) < 595 && t < 60) step(w, [{ buttons: Btn.Right, aim: 0 }]), t++;
  console.log('to full speed', t, 'ticks');
  const x = p.x;
  t = 0;
  while (p.vx > 0 && t < 60) step(w, []), t++;
  console.log('to a stop    ', t, 'ticks,', f(p.x - x), 'units');
  run(w, 20, [{ buttons: Btn.Right, aim: 0 }]);
  t = 0;
  while (p.vx > -595 && t < 60) step(w, [{ buttons: Btn.Left, aim: 0 }]), t++;
  console.log('full reversal', t, 'ticks');
});

/** Slot 0 attacks slot 1, who stands `gap` away and does nothing. */
function duel(weapon: number, gap: number, hold: number, n = 0): { w: World; ev: SimEvent[]; far: number; high: number; helpless: number; first: number; dmg: number } {
  const w = arena(flat, 2);
  const [a, b] = [w.players[0]!, w.players[1]!];
  put(a, 500, 782);
  put(b, 500 + gap, 782);
  run(w, 3);
  a.weapon = weapon;
  a.ammo = WEAPONS[weapon]!.ammo;
  if (n) {
    a.act = Act.None;
    a.actN = n - 1;
    a.actT = 10;
    a.actDur = 9;
  }
  const x0 = b.x;
  const y0 = b.y;
  const hp = b.hp;
  let far = 0;
  let high = 0;
  let helpless = 0;
  let first = -1;
  const ev = run(w, 150, (t) => [{ buttons: t < hold ? Btn.Attack : 0, aim: gap > 300 ? -0.02 : 0 }], (t, e) => {
    if (first < 0 && e.some((q) => q.t === Ev.Hit || q.t === Ev.Death || q.t === Ev.Explode)) first = t;
    far = Math.max(far, Math.abs(b.x - x0));
    high = Math.max(high, y0 - b.y);
    if (b.alive && (b.stun > 0 || b.tumble > 0 || b.freeze > 0)) helpless++;
  });
  return { w, ev, far, high, helpless, first, dmg: hp - b.hp };
}

section('knock', () => {
  console.log('weapon          first  dmg   far  high  helpless ticks');
  const rows: [string, number, number, number, number?][] = [
    ['jab', W.None, 50, 1], ['heavy punch', W.None, 50, 1, 2], ['katana', W.Katana, 90, 1], ['katana 2', W.Katana, 90, 1, 1], ['spear', W.Yari, 150, 1],
    ['bow tap', W.Yumi, 400, 2], ['bow full', W.Yumi, 400, 42], ['matchlock', W.Teppo, 400, 1], ['repeater 1', W.Dokyu, 300, 1], ['repeater 20', W.Dokyu, 300, 120],
    ['shuriken', W.Shuriken, 250, 1], ['bomb', W.Bakudan, 500, 1], ['fan near', W.Kaze, 80, 1], ['fan far', W.Kaze, 300, 1], ['flame 60', W.Hi, 160, 60],
    ['thunder', W.Kaminari, 500, 40], ['hook', W.Kusari, 400, 1], ['dragon', W.Ryu, 500, 1],
  ];
  for (const [name, weapon, gap, hold, n] of rows) {
    const r = duel(weapon, gap, hold, n);
    console.log(name.padEnd(14), f(r.first), f(r.dmg), f(r.far), f(r.high), f(r.helpless));
  }
});

section('recoil', () => {
  for (const [name, weapon, aim] of [
    ['matchlock level', W.Teppo, 0], ['matchlock down', W.Teppo, Math.PI / 2], ['fan down', W.Kaze, Math.PI / 2], ['repeater down', W.Dokyu, Math.PI / 2], ['thunder level', W.Kaminari, 0], ['kick level', W.None, 0],
  ] as const) {
    const w = solo();
    const p = w.players[0]!;
    if (name.includes('down') || weapon === W.None) run(w, 14, [{ buttons: Btn.Jump, aim }]);
    p.weapon = weapon;
    p.ammo = WEAPONS[weapon]!.ammo;
    const x0 = p.x;
    const y0 = p.y;
    let high = 0;
    let air = 0;
    const hold = weapon === W.Dokyu || weapon === W.Kaminari ? 200 : 2;
    run(w, 150, (t) => [{ buttons: t < hold ? Btn.Attack : 0, aim }], () => {
      high = Math.max(high, y0 - p.y);
      if (!p.onGround) air++;
    });
    console.log(name.padEnd(16), 'pushed', f(p.x - x0), 'up', f(high), 'air ticks', f(air));
  }
});

section('perf', () => {
  const lvl = makeLevel([FLOOR, { at: [300, 700, 800, 500, 1300, 650] }, { at: [900, 200, 900, 900] }, { at: [1100, 300, 1600, 500] }]);
  const w = arena(lvl, 6);
  const m = [0, 1, 2, 3, 4, 5].map((i) => masher(i + 1));
  const n = 20000;
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    for (const p of w.players) if (!p.alive) (put(p, 300 + p.slot * 200, 400), (p.alive = 1), (p.hp = 100));
    step(w, m.map((q) => q()));
  }
  console.log(((performance.now() - t0) / n * 1000).toFixed(1), 'us per step');
});
