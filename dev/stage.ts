/**
 * Reproducible stage viewer. /dev/stage.html?level=yama&seed=3&t=120&written=0.4&damage=0.3
 *   level     id, or an index, or "test" for the hand-made one with every material
 *   seed      backdrop seed
 *   t         levelT in ticks (moves strokes, floods)
 *   written   0..1 intro progress
 *   damage    0..1 share of chunks destroyed; hurt=0..1 lowers the hp of the rest
 *   hz        comma list overriding w.hz, e.g. hz=900 or hz=,30,800,300
 *   backdrop  override the motif; bare=1 hides the stage; edge=1 draws the collision outline
 *   paint=1 筆 ground · splash=x · bolt=x · bake=1 bake the stage and show paper only
 *   app=1 the game's own camera · stand=x,y somebody standing there
 *   cam=x,y,zoom · frames=n · play=1 run live
 */
import { createCamera } from '../src/client/app/camera.ts';
import { createInk } from '../src/client/gfx/index.ts';
import { stageFrom } from '../src/client/stage/index.ts';
import { applyPose, strokePose } from '../src/shared/levels/motion.ts';
import { LEVELS } from '../src/shared/levels/index.ts';
import type { LevelDef, Pose } from '../src/shared/levels/types.ts';
import { hash } from '../src/shared/rng.ts';
import { Ev } from '../src/shared/types.ts';
import type { SimEvent, World } from '../src/shared/types.ts';
import { testLevel } from './stage-level.ts';

let q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d);
const canvas = document.getElementById('c') as HTMLCanvasElement;

const ink = createInk(canvas);

async function show(query: string): Promise<number> {
  q = new URLSearchParams(query);
  const seed = num('seed', 1);
  const id = q.get('level') ?? 'test';
  const all: LevelDef[] = [...LEVELS, testLevel];
  let level = all.find((l) => l.id === id) ?? all[Number(id)] ?? testLevel;
  if (q.has('backdrop')) level = { ...level, backdrop: q.get('backdrop') as LevelDef['backdrop'] };
  if (q.has('bare')) level = { ...level, strokes: [], chunkCount: 0, hazards: [] };
  
  const chunks = new Uint8Array(level.chunkCount);
  for (const s of level.strokes) {
    const n = s.pts.length / 3 - 1;
    for (let i = 0; i < n; i++) {
      // Damage comes in bites, like bombs, not as single random chunks.
      const bite = hash(Math.floor((s.chunk0 + i) / 3), 900 + seed) < num('damage', 0);
      const hurt = num('hurt', 0) * hash(s.chunk0 + i, 901 + seed);
      chunks[s.chunk0 + i] = bite && s.hp < 255 ? 0 : s.hp === 255 ? 255 : Math.max(1, Math.round(s.hp * (1 - hurt)));
    }
  }
  const hz = [0, 0, 0, 0, 0, 0, 0, 0];
  (q.get('hz') ?? '').split(',').forEach((v, i) => v !== '' && (hz[i] = Number(v)));
  if (!q.has('hz')) hz[0] = 940;
  
  const w = {
    tick: 0, rng: seed * 7919, phase: 2, phaseT: 0, ts: 1, level: Math.max(0, LEVELS.findIndex((l) => l.id === id)), levelT: num('t', 0), round: 1, target: 5, winner: -1,
    players: [], projectiles: [], pickups: [], paint: [], chunks, hz, dropIn: 0, nextId: 1,
  } as unknown as World;
  if (q.has('paint')) {
    let px = 700;
    let py = 480;
    for (let i = 0; i < 34; i++) {
      const x = px + 22;
      const y = 480 + Math.sin(i * 0.25) * 70;
      w.paint.push({ id: i + 1, owner: i < 22 ? 1 : 2, x1: px, y1: py, x2: x, y2: y, r: 13, life: 30 + i * 13 });
      px = x;
      py = y;
      if (i === 21) px += 90;
    }
  }
  
  const stage = stageFrom(() => level);
  const [cx, cy, cz] = (q.get('cam') ?? '').split(',').map(Number);
  const fit = Math.min(innerWidth / 1920, innerHeight / 1080);
  const cam = { x: cx || 960, y: cy || 540, zoom: cz || fit * num('zoom', 1), rot: 0 };
  const written = num('written', 1);
  if (q.has('app')) {
    const rig = createCamera();
    rig.update(w, innerWidth, innerHeight, 1 / 60, level.pool === 'title' ? 'title' : 'play', { left: 0, top: 0, right: 0, bottom: 0 });
    Object.assign(cam, rig.cam);
  }
  const [sx, sy] = (q.get('stand') ?? '').split(',').map(Number);
  if (sx) w.players.push({ active: true, alive: true, x: sx, y: sy!, vx: 0, vy: 0 } as unknown as World['players'][number]);
  const event = (e: Partial<SimEvent>): void => stage.onEvent({ t: 0, tick: 7, a: -1, b: -1, k: 0, v: 0, x: 0, y: 0, dx: 0, dy: 0, ...e }, w, ink);
  
  let time = 0;
  let cpu = 0;
  let shown = 0;
  const setup: number[] = [];
  const outline: Pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };
  const at = { x: 0, y: 0 };
  
  function frame(dt: number, live: boolean): void {
    time += dt;
    if (live) {
      w.levelT += dt * 60;
      w.tick++;
    }
    const t0 = performance.now();
    stage.update(w, dt, time);
    ink.begin(cam, time, dt);
    if (!q.has('bake')) stage.draw(ink, w, q.has('play') ? Math.min(1, time / num('intro', 1.7)) : written);
    const spent = performance.now() - t0;
    if (sx) ink.draw({ pts: [sx, sy! - 40, 16, 1, sx, sy! + 40, 12, 1], color: 0xb3261e, seed: 1, boil: 0, fray: 0, layer: 'mid' });
    if (spent > 0.6 && shown < 24) setup.push(Number(spent.toFixed(1)));
    cpu = shown++ < 30 ? 0 : cpu ? cpu * 0.97 + spent * 0.03 : spent;
    if (q.has('edge')) {
      for (const s of level.strokes) {
        strokePose(s.motion, w.levelT, outline);
        for (const side of [-1, 1]) {
          const pts: number[] = [];
          for (let i = 0; i < s.pts.length; i += 3) {
            const j = Math.min(i, s.pts.length - 6);
            const dx = s.pts[j + 3]! - s.pts[j]!;
            const dy = s.pts[j + 4]! - s.pts[j + 1]!;
            const d = Math.hypot(dx, dy) || 1;
            applyPose(outline, s.pts[i]! - (dy / d) * side * s.pts[i + 2]!, s.pts[i + 1]! + (dx / d) * side * s.pts[i + 2]!, at);
            pts.push(at.x, at.y, 1, 1);
          }
          ink.draw({ pts, color: 0x00a0ff, seed: 1, boil: 0, fray: 0, opaque: true, layer: 'top' });
        }
      }
    }
    ink.end();
  }
  
  ink.newPaper('cut');
    await document.fonts.load('40px "Yuji Syuku"', level.haiku.jp.join(''));
    const e0 = performance.now();
  stage.enter(ink, w);
  setup.push(Number((performance.now() - e0).toFixed(1)));
  if (q.has('bake')) stage.bake(ink, w);
  const frames = num('frames', 6);
  for (let i = 0; i < 16 || (stage.busy() && i < 400); i++) {
    frame(1 / 60, false);
    await new Promise(requestAnimationFrame);
  }
  if (q.has('splash')) event({ t: Ev.Splash, x: num('splash', 960), y: hz[0], b: 0 });
  if (q.has('bolt')) event({ t: Ev.Bolt, v: 1, x: num('bolt', 960), y: -135, dx: num('bolt', 960) + 40, dy: 640 });
  if (q.has('break')) for (let i = 0; i < 5; i++) event({ t: Ev.Break, v: 0, k: i, x: num('break', 960) + i * 40, y: 600 });
  for (let i = 0; i < frames; i++) {
    frame(1 / 60, false);
    await new Promise(requestAnimationFrame);
  }
  if (q.has('perf')) {
    for (let i = 0; i < 180; i++) {
      frame(1 / 60, true);
      await new Promise(requestAnimationFrame);
    }
  }
  if (q.has('play')) {
    const label = document.getElementById('log')!;
    time = 0;
    let last = performance.now();
    const loop = (now: number): void => {
      frame(Math.min(0.05, (now - last) / 1000), true);
      last = now;
      label.textContent = `${level.id} cpu ${cpu.toFixed(2)} ms`;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  Object.assign(window, { setup });
  return cpu;
}

/** The screenshot script calls this again and again on one page. */
Object.assign(window, { show });
void show(location.search).then(() => Object.assign(window, { booted: true }));
