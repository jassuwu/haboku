import { describe, expect, it } from 'vitest';
import { castStage, geoAt } from '../src/shared/sim/geo.ts';
import { BLAST, GUARD, HURT, KICK, PUNCH, SHOT, SLASH, THRUST } from '../src/shared/sim/tuning.ts';
import { shoot, spawnPickup } from '../src/shared/sim/combat.ts';
import { Btn, Ev, HitKind, P, Phase, W, type Input, type PlayerState, type SimEvent, type World } from '../src/shared/types.ts';
import { WEAPONS } from '../src/shared/weapons.ts';
import { arena, FLOOR, makeLevel, no, put, run } from './sim.helpers.ts';

/** Ink lost per point of damage. */
const S = HURT.scale;

const flat = makeLevel([FLOOR]);
const A: Input = { buttons: Btn.Attack, aim: 0 };
const guardLeft: Input = { buttons: Btn.Block, aim: Math.PI };

/** Two fighters on a plain floor, `gap` apart, the left one armed and facing right. */
function duel(weapon: number, gap: number, level = flat): [World, PlayerState, PlayerState] {
  const w = arena(level, 2);
  const [a, b] = [w.players[0]!, w.players[1]!];
  put(a, 500, 782);
  put(b, 500 + gap, 782);
  run(w, 3);
  a.weapon = weapon;
  a.ammo = WEAPONS[weapon]!.ammo;
  return [w, a, b];
}
const hits = (ev: SimEvent[], k?: number) => ev.filter((e) => e.t === Ev.Hit && e.b === 1 && (k === undefined || e.k === k));
/** Press attack for one tick at t = 0. */
const click = (t: number): Input[] => [t < 2 ? A : no];

describe('bare hands', () => {
  it('chains three punches, the third launching and disarming', () => {
    const [w, a, b] = duel(W.None, 48);
    b.weapon = W.Katana;
    b.ammo = 10;
    const ev = run(w, 60, (t) => [{ buttons: t % 6 < 3 ? Btn.Attack : 0, aim: 0 }]);
    const h = hits(ev, HitKind.Punch);
    expect(h.map((e) => e.v)).toEqual([11, 11, 20]);
    expect(b.hp).toBeCloseTo(100 - 42 * S);
    expect(b.weapon).toBe(W.None);
    expect(w.pickups[0]?.weapon).toBe(W.Katana);
    expect(b.x - a.x).toBeGreaterThan(250);
  });

  it('hits each body once per swing', () => {
    const [w, , b] = duel(W.None, 45);
    run(w, 40, click);
    expect(b.hp).toBeCloseTo(100 - 11 * S);
  });

  it('does not reach through a wall', () => {
    const wall = makeLevel([FLOOR, { at: [540, 500, 540, 800], r: 6 }]);
    const [w, a, b] = duel(W.None, 80, wall);
    a.x = 510;
    b.x = 570;
    run(w, 30, click);
    expect(b.hp).toBe(100);
  });

  it('turns an attack in the air into a kick that throws the kicker too', () => {
    const [w, , b] = duel(W.None, 120);
    const ev = run(w, 60, (t) => [{ buttons: (t < 14 ? Btn.Jump : 0) | (t >= 12 && t < 14 ? Btn.Attack : 0), aim: 0.75 }]);
    expect(hits(ev, HitKind.Kick)).toHaveLength(1);
    expect(b.hp).toBeCloseTo(100 - KICK.dmg * S);
  });
});

describe('blades', () => {
  it.each([
    [W.Katana, 120, 42, HitKind.Slash],
    [W.Yari, 170, 38, HitKind.Pierce],
  ])('weapon %i reaches, cuts once and spends one use', (weapon, gap, dmg, kind) => {
    const [w, a, b] = duel(weapon, gap);
    const ev = run(w, 45, click);
    expect(hits(ev, kind)).toHaveLength(1);
    expect(b.hp).toBeCloseTo(100 - dmg * S);
    expect(a.ammo).toBe(WEAPONS[weapon]!.ammo - 1);
    expect(b.x).toBeGreaterThan(500 + gap + 100);
  });

  it('clash when they meet, and nobody is cut', () => {
    const [w, a, b] = duel(W.Katana, 110);
    b.weapon = W.Katana;
    b.ammo = 10;
    const ev = run(w, 30, (t) => (t < 2 ? [A, { buttons: Btn.Attack, aim: Math.PI }] : []));
    expect(ev.filter((e) => e.t === Ev.Clash)).toHaveLength(1);
    expect(a.hp + b.hp).toBe(200);
    expect(b.x - a.x).toBeGreaterThan(200);
  });

  it('cut arrows out of the air and bat bombs back', () => {
    const [w, a] = duel(W.Katana, 900);
    shoot(w, P.Arrow, 1, 700, 730, -1500, 0, 40);
    const ev = run(w, 12, (t) => [t > 2 && t < 5 ? A : no]);
    expect(ev.some((e) => e.t === Ev.Deflect && e.b === 0)).toBe(true);
    expect(w.projectiles).toHaveLength(0);
    expect(a.hp).toBe(100);

    const [w2, a2] = duel(W.None, 900);
    const bomb = shoot(w2, P.Bomb, 1, 620, 720, -600, 0, 0, 60);
    run(w2, 14, (t) => [t < 2 ? A : no]);
    expect(bomb.vx).toBeGreaterThan(300);
    expect(bomb.owner).toBe(0);
    expect(a2.hp).toBe(100);
  });
});

describe('guard', () => {
  it('soaks most of a blow it faces and none from behind', () => {
    const [w, , b] = duel(W.Katana, 110);
    run(w, 20, [no, guardLeft]);
    run(w, 20, (t) => [t < 2 ? A : no, guardLeft]);
    expect(b.hp).toBeCloseTo(100 - 42 * GUARD.leak * S);
    expect(b.weapon).toBe(W.None);
    expect(b.guard).toBeLessThan(0.65);

    const [w2, , b2] = duel(W.Katana, 110);
    run(w2, 20, [no, { buttons: Btn.Block, aim: 0 }]);
    run(w2, 20, (t) => [t < 2 ? A : no, { buttons: Btn.Block, aim: 0 }]);
    expect(b2.hp).toBeCloseTo(100 - 42 * S);
  });

  it('breaks into a long stun when it runs out', () => {
    const [w, a, b] = duel(W.Katana, 100);
    run(w, 20, [no, guardLeft]);
    let stunned = 0;
    run(w, 160, (t) => [t % 30 < 2 ? A : no, guardLeft], () => {
      a.x = Math.min(a.x, b.x - 90);
      a.x = Math.max(a.x, b.x - 100);
      stunned = Math.max(stunned, b.stun);
    });
    expect(stunned).toBeGreaterThan(GUARD.breakStun - 3);
  });

  it('parries in the first ticks: stuns and disarms the attacker', () => {
    const [w, a, b] = duel(W.Katana, 110);
    const ev = run(w, 16, (t) => [t < 2 ? A : no, t >= 1 ? guardLeft : no]);
    expect(ev.filter((e) => e.t === Ev.Parry)).toHaveLength(1);
    expect(b.hp).toBe(100);
    expect(a.weapon).toBe(W.None);
    expect(a.stun).toBeGreaterThan(20);
    expect(w.pickups).toHaveLength(1);
  });

  it('gives exactly nine ticks to parry', () => {
    const at = (wait: number) => {
      const [w, , b] = duel(W.None, 500);
      run(w, wait, [no, guardLeft]);
      shoot(w, P.Arrow, 0, b.x - 42, 720, 1500, 0, 40);
      return run(w, 1, [no, guardLeft]).some((e) => e.t === Ev.Parry);
    };
    expect([0, 1, 4, 8].map(at)).toEqual([true, true, true, true]);
    expect([9, 12, 40].map(at)).toEqual([false, false, false]);
  });

  it('sends projectiles back where the parrier aims', () => {
    const [w, a, b] = duel(W.None, 500);
    shoot(w, P.Arrow, 0, 850, 720, 1500, 0, 40);
    const ev = run(w, 40, (t) => [no, t < 9 ? guardLeft : no]);
    expect(ev.some((e) => e.t === Ev.Deflect && e.b === 1)).toBe(true);
    expect(b.hp).toBe(100);
    expect(a.hp).toBeCloseTo(100 - 40 * S);
  });
});

describe('ranged', () => {
  it('bow: a full draw hurts far more than a tap, and arrows stick', () => {
    const shot = (hold: number) => {
      const [w, , b] = duel(W.Yumi, 400);
      run(w, 80, (t) => [{ buttons: t < hold ? Btn.Attack : 0, aim: -0.02 }]);
      return (100 - b.hp) / S;
    };
    expect(shot(2)).toBeGreaterThan(17);
    expect(shot(2)).toBeLessThan(23);
    expect(shot(45)).toBeCloseTo(SHOT[P.Arrow]!.dmg, 0);

    const [w] = duel(W.Yumi, 900);
    const ev = run(w, 60, (t) => [{ buttons: t < 20 ? Btn.Attack : 0, aim: 0.5 }]);
    expect(ev.some((e) => e.t === Ev.Stick && e.k === P.Arrow)).toBe(true);
    expect(w.projectiles[0]).toMatchObject({ a: 1, stuck: 0 });
  });

  it('matchlock: nearly kills, and launches the shooter', () => {
    const [w, a, b] = duel(W.Teppo, 600);
    const x = a.x;
    let hp = 100;
    run(w, 40, click, () => (hp = b.alive ? b.hp : hp));
    expect(hp).toBeCloseTo(100 - 85 * S);
    expect(a.x).toBeLessThan(x - 200);

    const [w2, a2] = duel(W.Teppo, 900);
    run(w2, 10, [{ buttons: Btn.Jump, aim: Math.PI / 2 }]);
    const y = a2.y;
    let top = y;
    run(w2, 40, (t) => [{ buttons: Btn.Jump | (t < 2 ? Btn.Attack : 0), aim: Math.PI / 2 }], () => (top = Math.min(top, a2.y)));
    expect(y - top).toBeGreaterThan(200);
  });

  it('repeater: a stream of small hits, and hovering on the recoil', () => {
    const [w, , b] = duel(W.Dokyu, 300);
    const ev = run(w, 60, () => [A]);
    expect(hits(ev).length).toBeGreaterThan(5);
    expect(b.hp).toBeLessThan(60);

    const [w2, a2] = duel(W.Dokyu, 900);
    run(w2, 18, [{ buttons: Btn.Jump, aim: Math.PI / 2 }]);
    const y = a2.y;
    run(w2, 90, () => [{ buttons: Btn.Attack, aim: Math.PI / 2 }]);
    expect(Math.abs(a2.y - y)).toBeLessThan(150);
    expect(a2.onGround).toBe(0);
  });

  it('shuriken: a fan of three that bounces', () => {
    const wall = makeLevel([FLOOR, { at: [900, 100, 900, 800] }]);
    const [w] = duel(W.Shuriken, 300, wall);
    w.players[1]!.x = 1500;
    const ev = run(w, 60, click);
    expect(ev.filter((e) => e.t === Ev.Bounce && e.k === P.Shuriken).length).toBeGreaterThan(2);
    const [w2, , b2] = duel(W.Shuriken, 90);
    run(w2, 20, click);
    expect(b2.hp).toBeLessThanOrEqual(100.01 - 26 * S);
  });

  it('bomb: explodes on a body, on its fuse, and carves the stage', () => {
    const [w, , b] = duel(W.Bakudan, 380);
    const ev = run(w, 60, (t) => [{ buttons: t < 2 ? Btn.Attack : 0, aim: -0.2 }]);
    expect(ev.some((e) => e.t === Ev.Explode && e.v === BLAST.r)).toBe(true);
    expect(b.alive ? b.hp : 0).toBeLessThan(100 - 75 * S);

    const soft = makeLevel([{ at: [0, 800, 1900, 800], hp: 100 }]);
    const [w2] = duel(W.None, 1200, soft);
    const mid = 900;
    shoot(w2, P.Bomb, -1, mid, 760, 0, 0, 0, 20);
    run(w2, 30);
    const g = geoAt(w2);
    expect(castStage(w2, g, mid, 700, mid, 900, 1)).toBe(2);
    expect(castStage(w2, g, mid - 260, 700, mid - 260, 900, 1)).toBeLessThan(1);
    const gone = w2.chunks.filter((c) => c === 0).length;
    expect(gone).toBeGreaterThanOrEqual(3);
    expect(gone).toBeLessThanOrEqual(7);
  });

  it('war fan: blows bodies across the stage and projectiles back to their owner', () => {
    const [w, , b] = duel(W.Kaze, 150);
    const x = b.x;
    run(w, 60, click);
    expect(b.x - x).toBeGreaterThan(350);
    expect(b.hp).toBeCloseTo(100 - 5 * S);

    const [w2, a2, b2] = duel(W.Kaze, 700);
    shoot(w2, P.Arrow, 1, 760, 725, -1200, 0, 40);
    run(w2, 40, (t) => [t >= 2 && t < 4 ? A : no]);
    expect(a2.hp).toBe(100);
    expect(b2.hp).toBeLessThan(100 - 35 * S);
  });

  it('flame: sets alight and keeps burning', () => {
    const [w, , b] = duel(W.Hi, 130);
    const ev = run(w, 40, () => [A]);
    expect(ev.some((e) => e.t === Ev.Ignite && e.b === 1)).toBe(true);
    const hp = b.hp;
    expect(hp).toBeLessThan(85);
    run(w, 60);
    expect(b.hp).toBeLessThan(hp - 5);
    expect(b.lastHitBy).toBe(0);
  });

  it('thunder: a charge, then an instant bolt that chains once', () => {
    const w = arena(flat, 3);
    w.players.forEach((p, i) => i < 3 && put(p, [500, 900, 1150][i]!, 782));
    run(w, 3);
    w.players[0]!.weapon = W.Kaminari;
    w.players[0]!.ammo = 4;
    w.players[2]!.y -= 200;
    const ev: SimEvent[] = [];
    for (let t = 0; t < 40; t++) {
      put(w.players[2]!, 1150, 600);
      ev.push(...run(w, 1, [A]));
      if (w.players[1]!.hp < 100) break;
    }
    expect(ev.filter((e) => e.t === Ev.Bolt)).toHaveLength(2);
    expect(w.players[1]!.hp).toBeCloseTo(100 - 55 * S);
    expect(w.players[2]!.hp).toBeCloseTo(100 - 55 * 0.6 * S);
    // Letting go early cancels.
    const [w2, a2, b2] = duel(W.Kaminari, 300);
    run(w2, 60, (t) => [t < 20 ? A : no]);
    expect(b2.hp).toBe(100);
    expect(a2.ammo).toBe(4);
  });

  it('chain: yanks a body here, or yourself there', () => {
    const [w, a, b] = duel(W.Kusari, 450);
    const ev = run(w, 50, click);
    expect(ev.find((e) => e.t === Ev.Hook)?.b).toBe(1);
    expect(Math.abs(b.x - a.x)).toBeLessThan(260);

    const tower = makeLevel([FLOOR, { at: [900, 100, 900, 500] }]);
    const [w2, a2] = duel(W.Kusari, 1200, tower);
    const aim = Math.atan2(300 - a2.y + 12, 880 - a2.x);
    let near = 1e9;
    const ev2 = run(w2, 60, (t) => [{ buttons: t < 2 ? Btn.Attack : 0, aim }], () => (near = Math.min(near, Math.hypot(a2.x - 880, a2.y - 300))));
    expect(ev2.find((e) => e.t === Ev.Hook)?.b).toBe(-1);
    expect(near).toBeLessThan(110);
  });

  it('brush: paints ground that carries weight for eight seconds', () => {
    const gap = makeLevel([{ at: [100, 800, 500, 800], hp: 255 }]);
    const w = arena(gap, 1);
    const p = put(w.players[0]!, 440, 782);
    run(w, 3);
    p.weapon = W.Fude;
    p.ammo = 180;
    // Down and forward, then walk out onto it.
    run(w, 50, (t) => [{ buttons: Btn.Attack, aim: 0.62 - t * 0.008 }]);
    expect(w.paint.length).toBeGreaterThan(3);
    run(w, 25, [{ buttons: Btn.Right, aim: 0 }]);
    expect(p.x).toBeGreaterThan(560);
    expect(p.onGround).toBe(1);
    expect(p.groundStroke).toBe(-1);
    const ev = run(w, 520);
    expect(w.paint).toHaveLength(0);
    expect(ev.some((e) => e.t === Ev.Death && e.k === HitKind.Fall)).toBe(true);
  });

  it('brush: the wet tip shoves people along, without erasing them', () => {
    const [w, a, b] = duel(W.Fude, 200);
    const x = b.x;
    const ev = run(w, 60, () => [A]);
    const got = hits(ev);
    expect(got.length).toBeGreaterThan(0);
    expect(got.length).toBeLessThan(5);
    expect(b.x - x).toBeGreaterThan(80);
    expect(b.hp).toBeGreaterThan(60);
    expect(a.hp).toBe(100);
  });

  it('dragon: hunts through ink, eats it, and nearly kills', () => {
    const wall = makeLevel([FLOOR, { at: [900, 100, 900, 780], hp: 120 }]);
    const [w, a, b] = duel(W.Ryu, 900, wall);
    let hp = 100;
    const ev = run(w, 500, click, () => (hp = Math.min(hp, b.alive ? b.hp : 0)));
    expect(ev.filter((e) => e.t === Ev.Dragon)).toHaveLength(1);
    expect(ev.some((e) => e.t === Ev.Break)).toBe(true);
    expect(hp).toBeLessThanOrEqual(100 - 80 * S);
    expect(a.hp).toBe(100);
    expect(w.projectiles).toHaveLength(0);
  });
});

describe('things that ride on moving ink', () => {
  const lift = makeLevel([{ at: [200, 800, 1700, 800], hp: 255, motion: { type: 'slide', dx: 160, dy: -300, period: 200, phase: 0 } }]);
  const spin = makeLevel([{ at: [600, 500, 1300, 500], r: 24, hp: 200, motion: { type: 'spin', cx: 950, cy: 500, period: 300, phase: 0 } }]);

  it('arrows stay where they went in', () => {
    const w = arena(spin, 1);
    w.phase = Phase.Lobby;
    shoot(w, P.Arrow, -1, 1100, 100, 0, 1400, 20);
    run(w, 60);
    const a = w.projectiles[0]!;
    expect(a).toMatchObject({ a: 1, stuck: 0 });
    const { x, y } = a;
    // In the stroke's own space: on its surface, and not going anywhere while it turns.
    expect(Math.abs(Math.abs(y - 500) - 24 - 5)).toBeLessThan(3);
    run(w, 100);
    expect(a.x).toBe(x);
    expect(a.y).toBe(y);
  });

  it('bombs are carried and never sink in', () => {
    const w = arena(lift, 1);
    w.phase = Phase.Lobby;
    put(w.players[0]!, 1600, 780);
    const b = shoot(w, P.Bomb, -1, 900, 740, 0, 0, 0, 400);
    b.life = 400;
    run(w, 30);
    run(w, 170, [], () => {
      const s = (1 - Math.cos((2 * Math.PI * w.levelT) / 200)) / 2;
      expect(Math.abs(b.y - (800 - 300 * s - 18 - 13))).toBeLessThan(9);
    });
  });
});

describe('holding and letting go', () => {
  it('throws any weapon; a thrown spear is the best throw there is', () => {
    const thrown = (weapon: number) => {
      const [w, a, b] = duel(weapon, 350);
      run(w, 40, (t) => [t < 2 ? { buttons: Btn.Throw, aim: -0.05 } : no]);
      expect(a.weapon).toBe(W.None);
      return (100 - (b.alive ? b.hp : 0)) / S;
    };
    expect(thrown(W.Yari)).toBeCloseTo(65);
    for (const i of WEAPONS) if (i.id && i.id !== W.Yari && i.id !== W.Bakudan) expect(thrown(i.id), i.name).toBeLessThan(65);
  });

  it('throws a dry weapon on the next press, and it is gone afterwards', () => {
    const [w, a, b] = duel(W.Teppo, 300);
    a.ammo = 0;
    const ev = run(w, 60, click);
    expect(ev.some((e) => e.t === Ev.ThrowWeapon)).toBe(true);
    expect(b.hp).toBeLessThan(100 - 20 * S);
    expect(w.pickups).toHaveLength(0);
  });

  it('picks a talisman up on touch, but never swaps', () => {
    const [w, a] = duel(W.None, 900);
    spawnPickup(w, W.Yumi, 5, 700, 740, 0, 0);
    run(w, 40, [{ buttons: Btn.Right, aim: 0 }]);
    expect(a.weapon).toBe(W.Yumi);
    expect(a.ammo).toBe(5);
    spawnPickup(w, W.Katana, 5, a.x, 740, 0, 0);
    run(w, 40);
    expect(a.weapon).toBe(W.Yumi);
  });

  it('remembers an attack pressed a moment too early', () => {
    const [w] = duel(W.None, 900);
    const ev = run(w, 40, (t) => [t === 0 || t === 7 ? A : no]);
    expect(ev.filter((e) => e.t === Ev.Swing)).toHaveLength(2);
  });
});

describe('consequences', () => {
  it('credits a ring-out to whoever hit last', () => {
    const cliff = makeLevel([{ at: [300, 800, 640, 800], hp: 255 }]);
    const [w, a, b] = duel(W.None, 48, cliff);
    a.x = 540;
    b.x = 590;
    const ev = run(w, 200, (t) => [t % 6 < 3 && t < 50 ? A : no]);
    const d = ev.find((e) => e.t === Ev.Death)!;
    expect(d).toMatchObject({ a: 0, b: 1, k: HitKind.Fall });
    expect(a.kills).toBe(1);
    expect(b.deaths).toBe(1);
  });

  it('a wound makes the next blow throw further', () => {
    const fly = (hp: number) => {
      const [w, , b] = duel(W.Katana, 90);
      b.hp = hp;
      run(w, 60, click);
      return b.x;
    };
    expect(fly(50)).toBeGreaterThan(fly(100) + 15);
  });

  it('never locks anybody in place with small hits', () => {
    const [w, , b] = duel(W.Dokyu, 400);
    let free = 0;
    run(w, 60, () => [A, { buttons: Btn.Left, aim: Math.PI }], () => {
      if (b.stun <= 0 && b.freeze <= 0 && b.tumble <= 0) free++;
    });
    expect(free).toBeGreaterThan(18);
  });

  it('keeps helplessness short', () => {
    expect(HURT.tumbleMax + HURT.freezeMax).toBeLessThan(60);
    for (const m of [...PUNCH, ...SLASH, THRUST]) expect(m.cool).toBeLessThan(32);
  });

  it('leaves everybody alone during the intro and after the round', () => {
    for (const phase of [Phase.Intro, Phase.RoundEnd]) {
      const [w, , b] = duel(W.Katana, 100);
      w.phase = phase;
      run(w, 20, click);
      expect(b.hp).toBe(100);
    }
  });
});
