import { describe, expect, it } from 'vitest';
import { step } from '../src/shared/sim/index.ts';
import { MOVE } from '../src/shared/sim/tuning.ts';
import { Btn, Ev, HitKind, Mat, type Input, type PlayerState, type World } from '../src/shared/types.ts';
import { arena, depth, FLOOR, makeLevel, no, put, run, type Line } from './sim.helpers.ts';

const R: Input = { buttons: Btn.Right, aim: 0 };
const J: Input = { buttons: Btn.Jump, aim: 0 };

function solo(level: number, x: number, footY: number): [World, PlayerState] {
  const w = arena(level, 1);
  put(w.players[0]!, x, footY);
  run(w, 4);
  return [w, w.players[0]!];
}

describe('running and jumping', () => {
  const flat = makeLevel([FLOOR]);

  it('stands still without drifting or sinking', () => {
    const [w, p] = solo(flat, 600, 782);
    const { x, y } = p;
    run(w, 300);
    expect(p.onGround).toBe(1);
    expect(p.x).toBe(x);
    expect(p.y).toBe(y);
    expect(p.y + 46).toBeCloseTo(782, 1);
  });

  it('reaches full speed within a few ticks and stops as fast', () => {
    const [w, p] = solo(flat, 300, 782);
    run(w, 7, [R]);
    expect(p.vx).toBeCloseTo(MOVE.runBare, 0);
    run(w, 6);
    expect(p.vx).toBe(0);
  });

  it('jumps about two bodies high when held, much lower when tapped', () => {
    const height = (hold: number) => {
      const [w, p] = solo(flat, 600, 782);
      const y = p.y;
      let top = 0;
      run(w, 60, (t) => [t < hold ? J : no], () => (top = Math.max(top, y - p.y)));
      return top;
    };
    expect(height(60)).toBeGreaterThan(165);
    expect(height(60)).toBeLessThan(200);
    expect(height(3)).toBeLessThan(85);
    expect(height(8)).toBeGreaterThan(height(3) + 15);
  });

  it('forgives a jump pressed just after an edge and just before landing', () => {
    const ledge = makeLevel([{ at: [200, 600, 600, 600] }, FLOOR]);
    const [w, p] = solo(ledge, 560, 582);
    while (p.onGround) step(w, [R]);
    run(w, 3, [R]);
    expect(p.onGround).toBe(0);
    expect(run(w, 1, [{ buttons: Btn.Right | Btn.Jump, aim: 0 }]).some((e) => e.t === Ev.Jump)).toBe(true);

    const [w2, p2] = solo(flat, 600, 700);
    while (p2.y + 46 < 782 - 42) step(w2, []);
    const ev = run(w2, 12, [J]);
    expect(ev.filter((e) => e.t === Ev.Jump)).toHaveLength(1);
  });

  it('slides down walls and kicks off them', () => {
    const walls = makeLevel([FLOOR, { at: [900, 100, 900, 800] }]);
    const [w, p] = solo(walls, 860, 400);
    run(w, 30, [R]);
    expect(p.wall).toBe(1);
    expect(p.vy).toBeLessThanOrEqual(MOVE.wallSlide + 1);
    const ev = run(w, 1, [{ buttons: Btn.Right | Btn.Jump, aim: 0 }]);
    expect(ev.some((e) => e.t === Ev.WallJump)).toBe(true);
    expect(p.vx).toBeLessThan(-400);
    expect(p.vy).toBeLessThan(-800);
  });
});

describe('ink of every shape', () => {
  /** Walk right along a slope of the given angle for a while; how far up did we get? */
  const climb = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    const lvl = makeLevel([{ at: [0, 900, 600, 900, 600 + Math.cos(a) * 700, 900 - Math.sin(a) * 700], hp: 255 }]);
    const [w, p] = solo(lvl, 400, 882);
    const y = p.y;
    let shake = 0;
    let vy = 0;
    run(w, 70, [R], () => {
      if (Math.abs(p.y - vy) > 14 && vy) shake++;
      vy = p.y;
    });
    return { up: y - p.y, p, w, shake };
  };

  it.each([10, 25, 35, 45, 49])('walks up a %i degree stroke at full speed', (deg) => {
    const { up, p, shake } = climb(deg);
    expect(up).toBeGreaterThan(Math.sin((deg * Math.PI) / 180) * 330);
    expect(p.onGround).toBe(1);
    expect(shake).toBe(0);
  });

  it.each([56, 65, 80])('cannot walk up a %i degree stroke, and does not tremble trying', (deg) => {
    const { up, p, w } = climb(deg);
    expect(up).toBeLessThan(30);
    const { x, y } = p;
    let moved = 0;
    run(w, 30, [R], () => (moved = Math.max(moved, Math.abs(p.x - x) + Math.abs(p.y - y))));
    expect(moved).toBeLessThan(1);
    expect(p.onGround).toBe(1);
  });

  it('slides down a steep stroke but rests on a gentle one', () => {
    const steep = makeLevel([{ at: [600, 300, 850, 733], hp: 255 }, FLOOR]);
    const [w, p] = solo(steep, 740, 480);
    run(w, 40);
    expect(p.y + 46).toBeGreaterThan(740);
    const gentle = makeLevel([{ at: [500, 700, 900, 300], hp: 255 }]);
    const [w2, p2] = solo(gentle, 700, 460);
    run(w2, 20);
    const { x, y } = p2;
    run(w2, 200);
    expect(p2.onGround).toBe(1);
    expect(p2.x).toBe(x);
    expect(p2.y).toBe(y);
  });

  it('keeps its feet and its speed over crests, dips and kinks', () => {
    const hills = makeLevel([{ at: [0, 800, 300, 800, 500, 650, 700, 650, 900, 800, 1050, 700, 1200, 830, 1700, 830], hp: 255 }]);
    const [w, p] = solo(hills, 100, 782);
    let air = 0;
    let slow = 0;
    run(w, 150, [R], (t) => {
      if (!p.onGround) air++;
      if (t > 8 && Math.hypot(p.vx, p.vy) < 560) slow++;
    });
    expect(air).toBeLessThan(4);
    expect(slow).toBe(0);
    expect(p.x).toBeGreaterThan(1350);
  });

  it('does not notice seams, overlaps and stroke ends poking out of the floor', () => {
    // Overlapping floors a few units apart in height, uneven widths, and a post whose tip sticks out by 16.
    const patchy = makeLevel([
      { at: [0, 800, 420, 804], hp: 255 }, { at: [400, 801, 800, 797], r: [18, 22], hp: 255 }, { at: [780, 799, 1200, 803], r: [20, 16], hp: 255 },
      { at: [600, 795, 600, 1000], r: 20, hp: 255 }, { at: [1000, 790, 1000, 1000], r: 24, hp: 255 }, { at: [1190, 803, 1800, 803], hp: 255 },
    ]);
    const [w, p] = solo(patchy, 80, 780);
    let air = 0;
    let slow = 0;
    run(w, 140, [R], (t) => {
      if (!p.onGround) air++;
      if (t > 8 && p.vx < 500) slow++;
    });
    expect(p.x).toBeGreaterThan(1350);
    expect(slow).toBeLessThan(6);
    expect(air).toBeLessThan(4);
  });

  it('never eats a jump on a patchy floor', () => {
    const patchy = makeLevel(Array.from({ length: 20 }, (_, i): Line => ({ at: [i * 90, 800 + (i % 3) * 3, i * 90 + 100, 800 + ((i * 7) % 5)], r: [15 + (i % 4), 17], hp: 255 })));
    for (let x = 100; x < 1700; x += 13) {
      const [w, p] = solo(patchy, x, 778);
      run(w, 3, [R]);
      const y = p.y;
      const ev = run(w, 8, [{ buttons: Btn.Jump | Btn.Right, aim: 0 }]);
      expect(ev.filter((e) => e.t === Ev.Jump)).toHaveLength(1);
      expect(y - p.y).toBeGreaterThan(80);
    }
  });

  it('lets go of the crook between two steep strokes', () => {
    const crook = makeLevel([{ at: [600, 200, 760, 700], hp: 255 }, { at: [960, 200, 760, 700], hp: 255 }]);
    const [w, p] = solo(crook, 770, 500);
    run(w, 60);
    expect(p.onGround).toBe(1);
    const y = p.y;
    run(w, 14, [J]);
    expect(y - p.y).toBeGreaterThan(120);
  });

  it('jumps up through one-way ink, lands on it, and drops back through', () => {
    const shelf = makeLevel([FLOOR, { at: [400, 640, 900, 640], r: 12, mat: Mat.OneWay }]);
    const [w, p] = solo(shelf, 600, 782);
    run(w, 60, [J]);
    expect(p.onGround).toBe(1);
    expect(p.y + 46).toBeCloseTo(628, 0);
    run(w, 30);
    expect(p.y + 46).toBeCloseTo(628, 0);
    run(w, 2, [{ buttons: Btn.Down, aim: 0 }]);
    run(w, 30);
    expect(p.y + 46).toBeCloseTo(782, 0);
  });

  it('skids on ice, bounces on bounce, burns on vermilion', () => {
    const slide = (mat: number) => {
      const [w, p] = solo(makeLevel([{ ...FLOOR, mat }]), 200, 782);
      run(w, 60, [R]);
      const x = p.x;
      run(w, 60);
      return p.x - x;
    };
    expect(slide(Mat.Ice)).toBeGreaterThan(slide(Mat.Solid) + 300);

    const [w, p] = solo(makeLevel([{ ...FLOOR, mat: Mat.Bounce }]), 600, 400);
    let top = 1e9;
    run(w, 60);
    run(w, 200, [], () => (top = Math.min(top, p.y)));
    expect(top).toBeLessThan(560);

    const [w2, p2] = solo(makeLevel([{ ...FLOOR, mat: Mat.Deadly }]), 600, 500);
    // One touch burns and throws you clear, the second is the end.
    let up = 0;
    const ev = run(w2, 50, [], () => (up = Math.min(up, p2.vy)));
    expect(ev.filter((e) => e.t === Ev.Hit).map((e) => e.k)).toEqual([HitKind.Deadly]);
    expect(p2.alive).toBe(1);
    expect(p2.hp).toBeLessThan(65);
    expect(up).toBeLessThan(-900);
    const next = run(w2, 200).filter((e) => e.t === Ev.Hit || e.t === Ev.Death);
    expect(next[0]).toMatchObject({ t: Ev.Death, k: HitKind.Deadly });
  });

  it('crumbles shortly after being stood on', () => {
    const lvl = makeLevel([{ at: [200, 600, 1000, 600], mat: Mat.Crumble, hp: 60 }, FLOOR]);
    const [w, p] = solo(lvl, 600, 582);
    expect(p.onGround).toBe(1);
    run(w, 20);
    expect(p.y + 46).toBeCloseTo(582, 0);
    const ev = run(w, 60);
    expect(ev.some((e) => e.t === Ev.Break)).toBe(true);
    expect(p.y + 46).toBeCloseTo(782, 0);
  });
});

describe('moving ink', () => {
  it('carries whoever stands on it, up, down, sideways and around', () => {
    for (const motion of [
      { type: 'slide', dx: 300, dy: 0, period: 240, phase: 0 },
      { type: 'slide', dx: 0, dy: -260, period: 200, phase: 0 },
      { type: 'slide', dx: 200, dy: 200, period: 300, phase: 0 },
      { type: 'swing', cx: 700, cy: 100, amp: 0.35, period: 260, phase: 0 },
    ] as const) {
      const [w, p] = solo(makeLevel([{ at: [550, 600, 850, 600], motion, hp: 255 }]), 700, 582);
      let air = 0;
      let deep = 0;
      run(w, 500, [], () => {
        if (!p.onGround) air++;
        deep = Math.max(deep, depth(w, p));
      });
      expect(p.alive).toBe(1);
      expect(air).toBe(0);
      expect(deep).toBeLessThan(0.6);
    }
  });

  it('gives a jump the speed of the platform', () => {
    const lvl = makeLevel([{ at: [300, 600, 700, 600], motion: { type: 'slide', dx: 900, dy: 0, period: 300, phase: 0 }, hp: 255 }]);
    const [w, p] = solo(lvl, 500, 582);
    run(w, 70);
    const x = p.x;
    run(w, 20, [J]);
    expect(p.x - x).toBeGreaterThan(80);
  });

  it('crushes a body against anything solid, and only then', () => {
    const press = makeLevel([FLOOR, { at: [500, 500, 900, 500], motion: { type: 'slide', dx: 0, dy: 280, period: 240, phase: 0 }, hp: 255 }]);
    const [w, p] = solo(press, 700, 782);
    const ev = run(w, 130);
    expect(p.alive === 0 || ev.some((e) => e.t === Ev.Death)).toBe(true);
    expect(ev.find((e) => e.t === Ev.Death)?.k).toBe(HitKind.Crush);

    const pusher = makeLevel([FLOOR, { at: [400, 500, 400, 760], motion: { type: 'slide', dx: 500, dy: 0, period: 240, phase: 0 }, hp: 255 }]);
    const [w2, p2] = solo(pusher, 600, 782);
    run(w2, 119);
    expect(p2.alive).toBe(1);
    expect(p2.x).toBeGreaterThan(900);
  });
});
