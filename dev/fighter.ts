/**
 * Pose sheets and filmstrips for the puppets. Everything is simulated from scratch with a fixed
 * step, so the same query string always gives the same picture.
 *   ?sheet=acts|holds|hp|run|walk|...   ?strip=slash&n=0&w=1&aim=0&f=12&every=1&from=-2
 *   ?live=slash|bomb|dragon|...&level=ichi&at=20   (real sim, see fighter-live.ts)
 *   ?ink=stub   ?zoom=
 */
import { BODY_H } from '../src/shared/constants.ts';
import type { LevelDef } from '../src/shared/levels/types.ts';
import { Act, Ev, W, type PlayerState, type World } from '../src/shared/types.ts';
import { WEAPONS } from '../src/shared/weapons.ts';
import type { Actors } from '../src/client/fighter/api.ts';
import { createActors } from '../src/client/fighter/index.ts';
import type { InkRenderer } from '../src/client/gfx/api.ts';
import { createStubInk } from './fighter-ink-stub.ts';
import { act, ammoOf, floorLevel, integrate, mockWorld, type Script } from './fighter-mock.ts';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const canvas = document.getElementById('c') as HTMLCanvasElement;

interface Cell {
  label: string;
  run: Script;
  /** Tick at which the picture is taken. */
  at: number;
}
interface Live {
  actors: Actors;
  w: World;
}

/** Run a script up to tick `at`, placed so the fighter ends up at (x, floor). */
function play(c: Cell, x: number, floor: number, fps = 60): Live {
  const level: LevelDef = floorLevel(floor);
  const sim = (ox: number, actors: Actors | null): { w: World; p: PlayerState } => {
    const w = mockWorld(level);
    const p = w.players[c.run.slot ?? 0]!;
    p.active = p.alive = 1;
    p.x = ox;
    p.y = floor - BODY_H / 2;
    p.weapon = c.run.weapon ?? 0;
    p.ammo = c.run.ammo ?? ammoOf(p.weapon);
    p.hp = c.run.hp ?? 100;
    p.aim = c.run.aim ?? 0;
    p.facing = Math.cos(p.aim) >= -1e-6 ? 1 : -1;
    const settle = Math.round((c.run.settle ?? 1.5) * 60);
    const sub = 60 / fps;
    for (let i = -settle; i <= c.at; i++) {
      c.run.drive?.(p, i, w);
      p.facing = Math.cos(p.aim) >= -1e-6 ? 1 : -1;
      integrate(p, floor);
      w.tick++;
      w.levelT++;
      for (const e of pending) actors?.onEvent(e, w);
      pending.length = 0;
      if (i % sub === 0 || i === c.at) actors?.update(w, sub / 60, (i + settle) / 60);
    }
    return { w, p };
  };
  // Dry run first, to know how far they travel.
  const dry = sim(0, null);
  pending.length = 0;
  const actors = createActors([level]);
  const { w } = sim(x - dry.p.x, actors);
  return { actors, w };
}
const pending: Parameters<Actors['onEvent']>[0][] = [];
export const hitEvent = (b: number, x: number, y: number, dx: number, dy: number, v: number, k = 1) =>
  pending.push({ t: Ev.Hit, tick: 0, a: -1, b, k, v, x, y, dx, dy });
export const deathEvent = (b: number, x: number, y: number, dx: number, dy: number, k: number) =>
  pending.push({ t: Ev.Death, tick: 0, a: -1, b, k, v: 0, x, y, dx, dy });

const aim = num('aim', 0);
const slot = num('slot', 1);

const RUNS: Record<string, (w: number) => Script> = {
  idle: (weapon) => ({ weapon }),
  run: (weapon) => ({ weapon, drive: (p) => (p.vx = 560) }),
  walk: (weapon) => ({ weapon, drive: (p) => (p.vx = 190) }),
  back: (weapon) => ({ weapon, drive: (p) => (p.vx = -420) }),
  jump: (weapon) => ({
    weapon,
    drive: (p, t) => {
      p.vx = t < 0 && q.get('vx') === null ? 420 : num('vx', 420);
      if (t === 0) {
        p.vy = -1000;
        p.onGround = 0;
      }
    },
  }),
  turn: (weapon) => ({
    weapon,
    drive: (p, t) => {
      p.aim = t < 0 ? 0 : Math.PI;
      p.vx = t < 0 ? 560 : Math.max(-560, 560 - t * 175);
    },
  }),
  stop: (weapon) => ({ weapon, drive: (p, t) => (p.vx = t < 0 ? 560 : Math.max(0, 560 - t * 126)) }),
  wall: (weapon) => ({
    weapon,
    drive: (p, t) => {
      p.onGround = 0;
      p.wall = 1;
      p.aim = Math.PI + 0.2;
      p.vy = t < 0 ? 0 : 230;
      p.vy -= 45;
      p.vx = 0;
      p.airT = 20;
      if (p.y > 0) p.y = Math.min(p.y, 1e9);
    },
  }),
  hurt: (weapon) => ({
    weapon,
    drive: (p, t) => {
      if (t === 0) {
        p.vx = -500;
        p.vy = -260;
        p.onGround = 0;
        p.stun = 22;
        p.freeze = 6;
        hitEvent(p.slot, p.x, p.y, -500, -260, 30);
      }
      if (p.onGround && p.freeze <= 0) p.vx *= 0.85;
    },
  }),
  tumble: (weapon) => ({
    weapon,
    drive: (p, t) => {
      if (t === 0) {
        p.vx = -900;
        p.vy = -620;
        p.onGround = 0;
        p.tumble = 40;
        p.stun = 26;
        p.freeze = 7;
        hitEvent(p.slot, p.x, p.y, -900, -620, 42);
      }
      if (p.onGround && p.tumble <= 0) p.vx *= 0.8;
    },
  }),
  stun: (weapon) => ({ weapon, drive: (p, t) => (p.stun = t < 0 ? 0 : 40) }),
  guard: (weapon) => ({
    weapon,
    drive: (p, t) => {
      p.blockT = t < 0 ? 0 : t + 1;
      p.guard = num('guard', 1);
    },
  }),
  tired: (weapon) => ({ weapon, drive: (p) => (p.guard = 0.06) }),
  land: (weapon) => ({
    weapon,
    drive: (p, t) => {
      if (t === -30) {
        p.y -= 330;
        p.vy = 0;
        p.onGround = 0;
      }
    },
  }),
};
const ACTS: Record<string, [number, number]> = {
  punch: [Act.Punch, W.None], kick: [Act.Kick, W.None], slash: [Act.Slash, W.Katana], thrust: [Act.Thrust, W.Yari],
  shoot: [Act.Shoot, W.Teppo], charge: [Act.Charge, W.Yumi], throw: [Act.Throw, W.Katana], gust: [Act.Gust, W.Kaze],
  flame: [Act.Flame, W.Hi], paint: [Act.Paint, W.Fude], hook: [Act.Hook, W.Kusari], summon: [Act.Summon, W.Ryu],
};
function actScript(name: string, n: number, weapon: number, dir: number): Script {
  const [id, dw] = ACTS[name]!;
  return {
    weapon: weapon >= 0 ? weapon : dw,
    aim: dir,
    drive: (p, t) => {
      if (id === Act.Kick) {
        if (t === -4) {
          p.vy = -700;
          p.onGround = 0;
          p.vx = Math.cos(dir) * 430;
        }
      }
      act(p, t, 0, id, n);
      const lunge = id === Act.Slash ? 330 : id === Act.Thrust ? 560 : id === Act.Punch ? (n === 2 ? 470 : 270) : 0;
      if (lunge) p.vx = t === 1 ? Math.cos(dir) * lunge : p.vx * 0.82;
    },
  };
}

function cells(): { list: Cell[]; cols: number; cw: number; ch: number; zoom: number } {
  const strip = q.get('strip');
  if (strip) {
    const f = num('f', 12);
    const every = num('every', 1);
    const from = num('from', -1);
    const weapon = num('w', -1);
    const base = RUNS[strip] ? { ...RUNS[strip]!(Math.max(0, weapon)), aim: q.has('aim') ? aim : undefined } : actScript(strip, num('n', 0), weapon, aim);
    base.slot = slot;
    base.hp = num('hp', 100);
    if (q.has('ammo')) base.ammo = num('ammo', 0);
    const list = Array.from({ length: f }, (_, i) => ({ label: `${strip} ${from + i * every}`, run: base, at: from + i * every }));
    return { list, cols: num('cols', 6), cw: num('cw', 240), ch: num('ch', 200), zoom: num('zoom', 1) };
  }
  const sheet = q.get('sheet') ?? 'acts';
  const list: Cell[] = [];
  if (sheet === 'holds') {
    const at = num('at', 0);
    for (const i of WEAPONS) list.push({ label: `${i.kanji} ${i.name}`, run: { weapon: i.id, slot, aim, hp: num('hp', 100), ammo: q.has('ammo') ? num('ammo', 0) : undefined }, at });
    return { list, cols: 7, cw: 210, ch: 220, zoom: num('zoom', 1) };
  }
  if (sheet === 'hp') {
    // One slot per row, so a health step is judged against its neighbour in the same ink.
    const move = RUNS[q.get('do') ?? 'idle']!;
    for (const s of q.get('slots')?.split(',').map(Number) ?? [0, slot]) for (const hp of [100, 80, 60, 40, 20, 5]) list.push({ label: `hp ${hp}`, run: { ...move(num('w', 0)), hp, slot: s }, at: num('at', 0) });
    return { list, cols: 6, cw: num('cw', 200), ch: num('ch', 200), zoom: num('zoom', 1) };
  }
  if (sheet === 'slots') {
    for (let s = 0; s < 6; s++) list.push({ label: `slot ${s}`, run: { slot: s, ...RUNS[q.get('do') ?? 'run']!(num('w', 0)) }, at: 5 + s * 3 });
    for (const c of list) c.run.slot = list.indexOf(c);
    return { list, cols: 3, cw: 300, ch: 220, zoom: num('zoom', 1) };
  }
  if (sheet === 'moves') {
    for (const [m, ats] of Object.entries({ idle: [0, 40], walk: [0, 8], run: [0, 5], back: [0, 5], jump: [2, 12, 22, 34, 44], land: [0, 3], turn: [2, 5], stop: [2, 8], wall: [6], stun: [12], guard: [2, 30], tired: [4], hurt: [3, 12], tumble: [4, 14, 26, 50] }))
      for (const at of ats) list.push({ label: `${m} ${at}`, run: { ...RUNS[m]!(num('w', 0)), slot }, at });
    return { list, cols: 7, cw: 200, ch: 210, zoom: num('zoom', 1) };
  }
  for (const [name, [id]] of Object.entries(ACTS)) {
    for (const n of id === Act.Punch ? [0, 1, 2] : id === Act.Slash ? [0, 1] : [0]) {
      const ats = id === Act.Charge ? [4, 20, 38] : id === Act.Kick ? [2, 6, 14] : [2, 5, 11];
      for (const at of ats) list.push({ label: `${name}${n} t${at}`, run: { ...actScript(name, n, -1, aim), slot }, at });
    }
  }
  return { list, cols: 9, cw: 210, ch: 210, zoom: num('zoom', 0.9) };
}

async function makeInk(): Promise<InkRenderer> {
  if (q.get('ink') !== 'stub') {
    const mods = import.meta.glob('../src/client/gfx/index.ts');
    const load = Object.values(mods)[0];
    if (load) return ((await load()) as { createInk(c: HTMLCanvasElement): InkRenderer }).createInk(canvas);
  }
  return createStubInk(canvas);
}

async function main() {
  if (q.has('live')) {
    const { live } = await import('./fighter-live.ts');
    const go = live(await makeInk(), q);
    go(num('at', 0));
    Object.assign(window, { __goto: go, __ready: true });
    return;
  }
  const { list, cols, cw, ch, zoom } = cells();
  const rows = Math.ceil(list.length / cols);
  const ink = await makeInk();
  const vw = innerWidth / zoom;
  const vh = innerHeight / zoom;
  const x0 = 0;
  const y0 = 0;
  const fps = num('fps', 60);
  const lives = list.map((c, i) => {
    const x = x0 + (i % cols) * cw + cw / 2;
    const floor = y0 + Math.floor(i / cols) * ch + ch - 34;
    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.textContent = c.label;
    tag.style.left = `${((i % cols) * cw + 8) * zoom}px`;
    tag.style.top = `${(floor - y0 + 18) * zoom}px`;
    document.body.append(tag);
    return { ...play(c, x, floor, fps), x, floor };
  });
  const cam = { x: x0 + vw / 2, y: y0 + vh / 2, zoom, rot: 0 };
  const t = num('t', 1);
  for (let k = 0; k < 3; k++) {
    ink.begin(cam, t, 1 / 60);
    for (const l of lives) {
      const pts = [l.x - cw * 0.42, l.floor + 5, 5, 0.35, l.x, l.floor + 5, 5, 0.3, l.x + cw * 0.42, l.floor + 5, 4, 0.12];
      ink.draw({ pts, color: 0x17130f, seed: 3, fray: 0.9, alpha: 0.35, layer: 'back' });
      l.actors.draw(ink, l.w);
    }
    ink.end();
    await new Promise((f) => requestAnimationFrame(f));
  }
  void rows;
  (window as unknown as { __ready: boolean }).__ready = true;
}
void main();
