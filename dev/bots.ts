/**
 * Bots under a plain light: stage, bodies, aims, plans. No art.
 *   /dev/bots.html?level=yama&n=4&skill=1&seed=1          live
 *   window.sheet({ from, every, cols, rows })             contact sheet, for scripts/arena-look.ts
 */
import { makeBot, type Brain } from '../src/shared/bot/index.ts';
import { ARENA_H, ARENA_W } from '../src/shared/constants.ts';
import { navOf } from '../src/shared/bot/graph.ts';
import { PIGMENTS } from '../src/shared/identity.ts';
import { LEVELS, levelIndex } from '../src/shared/levels/index.ts';
import { applyPose, strokePose } from '../src/shared/levels/motion.ts';
import { addPlayer, createWorld, startMatch, step } from '../src/shared/sim/index.ts';
import { Mat, P, Phase, W, type Input, type World } from '../src/shared/types.ts';
import { WEAPONS } from '../src/shared/weapons.ts';

const q = new URLSearchParams(location.search);
const level = levelIndex(q.get('level') ?? 'yama');
const n = Number(q.get('n') ?? 4);
const skill = Number(q.get('skill') ?? 1);
const seed = Number(q.get('seed') ?? 1);

function open(): World | undefined {
  for (let k = 0; k < 4000; k++) {
    const room = LEVELS[level].pool === 'lobby' || LEVELS[level].pool === 'title';
    // Never on the wanted stage itself: the first round will not repeat what the lobby was.
    const w = createWorld({ seed: seed * 4099 + k * 31, target: LEVELS[level].pool === 'final' ? 1 : 5, level: room ? level : undefined });
    for (let i = 0; i < n; i++) addPlayer(w, i);
    if (room) return w;
    startMatch(w);
    if (w.level === level) return w;
  }
}
const w = open()!;
const bots = Array.from({ length: n }, (_, i) => makeBot(i, skill, seed * 131 + i) as Brain);
const trail: { x: number; y: number }[][] = Array.from({ length: n }, () => []);
const inputs: Input[] = [];
function tick() {
  for (let i = 0; i < n; i++) inputs[i] = bots[i].think(w);
  step(w, inputs);
  for (let i = 0; i < n; i++) {
    if (w.players[i].alive) trail[i].push({ x: w.players[i].x, y: w.players[i].y });
    if (trail[i].length > 26) trail[i].shift();
  }
}

const canvas = document.getElementById('c') as HTMLCanvasElement;
const g = canvas.getContext('2d')!;
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };
const pt = { x: 0, y: 0 };
const modes = ['idle', 'fetch', 'fight', 'escape', 'hide', 'gloat'];

function draw(x0: number, y0: number, s: number) {
  g.save();
  g.translate(x0, y0);
  g.scale(s, s);
  g.beginPath();
  g.rect(0, 0, ARENA_W, ARENA_H);
  g.fillStyle = '#f6efdf';
  g.fill();
  g.clip();
  const lv = LEVELS[w.level];
  for (const st of lv.strokes) {
    strokePose(st.motion, w.levelT, pose);
    g.strokeStyle = ['#3a3632', '#857c70', '#9fc4d8', '#c9a24a', '#c8301c', '#b9a68f'][st.mat];
    g.lineCap = 'round';
    for (let i = 0; i < st.pts.length / 3 - 1; i++) {
      if (!w.chunks[st.chunk0 + i]) continue;
      g.lineWidth = st.pts[i * 3 + 2] * 2;
      g.beginPath();
      applyPose(pose, st.pts[i * 3], st.pts[i * 3 + 1], pt);
      g.moveTo(pt.x, pt.y);
      applyPose(pose, st.pts[i * 3 + 3], st.pts[i * 3 + 4], pt);
      g.lineTo(pt.x, pt.y);
      g.stroke();
    }
  }
  void Mat;
  for (const p of w.paint) {
    g.strokeStyle = '#111';
    g.lineWidth = p.r * 2;
    g.beginPath();
    g.moveTo(p.x1, p.y1);
    g.lineTo(p.x2, p.y2);
    g.stroke();
  }
  if (w.hz[0] > 0 && lv.hazards.some((h) => h.type <= 2)) {
    g.fillStyle = '#2228';
    g.fillRect(0, w.hz[0], ARENA_W, 2000);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const k of w.pickups) {
    g.fillStyle = '#fff';
    g.fillRect(k.x - 22, k.y - 30, 44, 60);
    g.strokeStyle = '#000';
    g.lineWidth = 3;
    g.strokeRect(k.x - 22, k.y - 30, 44, 60);
    g.fillStyle = '#000';
    g.font = '40px serif';
    g.fillText(WEAPONS[k.weapon].kanji, k.x, k.y);
  }
  for (const b of w.projectiles) {
    g.fillStyle = b.owner >= 0 ? hex(PIGMENTS[b.owner].hex) : '#c00';
    g.beginPath();
    g.arc(b.x, b.y, b.kind === P.Dragon ? 34 : b.kind === P.Bomb ? 18 : 9, 0, 7);
    g.fill();
    g.strokeStyle = g.fillStyle;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(b.x, b.y);
    g.lineTo(b.x - b.vx * 0.03, b.y - b.vy * 0.03);
    g.stroke();
  }
  for (let i = 0; i < n; i++) {
    const p = w.players[i];
    const c = hex(PIGMENTS[i].hex);
    g.strokeStyle = c;
    g.lineWidth = 4;
    g.globalAlpha = 0.5;
    g.beginPath();
    trail[i].forEach((t, k) => (k ? g.lineTo(t.x, t.y) : g.moveTo(t.x, t.y)));
    g.stroke();
    g.globalAlpha = 1;
    if (!p.alive) continue;
    g.lineWidth = 38;
    g.globalAlpha = 0.35 + (0.65 * p.hp) / 100;
    g.beginPath();
    g.moveTo(p.x, p.y - 27);
    g.lineTo(p.x, p.y + 27);
    g.stroke();
    g.globalAlpha = 1;
    g.strokeStyle = '#000';
    g.lineWidth = p.buttons & 16 ? 9 : 4;
    g.beginPath();
    g.moveTo(p.x, p.y - 12);
    g.lineTo(p.x + Math.cos(p.aim) * 70, p.y - 12 + Math.sin(p.aim) * 70);
    g.stroke();
    if (p.blockT > 0) {
      g.strokeStyle = '#06f';
      g.lineWidth = 8;
      g.beginPath();
      g.arc(p.x, p.y, 60, p.aim - 1, p.aim + 1);
      g.stroke();
    }
    g.fillStyle = '#000';
    g.font = '34px serif';
    g.fillText(p.weapon === W.None ? '' : WEAPONS[p.weapon].kanji, p.x, p.y - 75);
    g.font = '22px monospace';
    g.fillStyle = c;
    g.fillText(`${bots[i].persona.name} ${p.stun > 0 || p.tumble > 0 ? 'LIMP' : modes[bots[i].mode]}`, p.x, p.y - 108);
  }
  g.fillStyle = '#000';
  g.textAlign = 'left';
  g.font = '34px monospace';
  g.fillText(`${(w.levelT / 60).toFixed(2)}s`, 16, 30);
  g.restore();
}

/** The stage as the bots know it: spots coloured by which others can reach them and be reached. */
window.graph = (s = 0.5) => {
  canvas.width = ARENA_W * s;
  canvas.height = ARENA_H * s;
  draw(0, 0, s);
  const nav = navOf(LEVELS[level]);
  g.save();
  g.scale(s, s);
  for (let i = 0; i < nav.n; i++) {
    for (let e = nav.from[i]; e < nav.from[i + 1]; e++) {
      const t = nav.to[e];
      if (nav.reach[t * nav.n + i] && nav.kind[e] !== 2) continue;
      g.strokeStyle = nav.reach[t * nav.n + i] ? '#0a02' : '#d006';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(nav.x[i], nav.y[i] + 30);
      g.lineTo(nav.x[t], nav.y[t] + 30);
      g.stroke();
    }
  }
  const group = new Int16Array(nav.n).fill(-1);
  let k = 0;
  for (let i = 0; i < nav.n; i++) {
    if (group[i] >= 0) continue;
    for (let j = 0; j < nav.n; j++) if (nav.reach[i * nav.n + j] && nav.reach[j * nav.n + i]) group[j] = k;
    k++;
  }
  for (let i = 0; i < nav.n; i++) {
    g.fillStyle = `hsl(${(group[i] * 137) % 360} 90% 45%)`;
    g.beginPath();
    g.arc(nav.x[i], nav.y[i] + 40, 9, 0, 7);
    g.fill();
  }
  LEVELS[level].spawns.forEach(([x, y], i) => {
    g.fillStyle = '#00f';
    g.font = '40px monospace';
    g.fillText('S' + i, x, y - 30);
  });
  g.restore();
};

declare global {
  interface Window {
    graph(scale?: number): void;
    sheet(o: { from: number; every: number; cols: number; rows: number; scale?: number }): number;
  }
}
window.sheet = (o) => {
  const s = o.scale ?? 0.25;
  canvas.width = ARENA_W * s * o.cols;
  canvas.height = ARENA_H * s * o.rows;
  while (w.levelT < o.from && w.phase <= Phase.Fight) tick();
  for (let r = 0; r < o.rows; r++) {
    for (let c = 0; c < o.cols; c++) {
      draw(c * ARENA_W * s, r * ARENA_H * s, s);
      for (let k = 0; k < o.every; k++) tick();
    }
  }
  return w.levelT;
};

if (!q.has('still')) {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  setInterval(tick, 1000 / 60);
  const loop = () => {
    draw(0, 0, Math.min(innerWidth / ARENA_W, innerHeight / ARENA_H));
    requestAnimationFrame(loop);
  };
  loop();
}
