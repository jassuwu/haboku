/** Boxes instead of ink: the real session and server with nothing in the way. ?mode=create|quick|local or ?join=CODE */
import type { Session } from '../src/client/net/api.ts';
import { net } from '../src/client/net/index.ts';
import { PIGMENTS } from '../src/shared/identity.ts';
import { LEVELS } from '../src/shared/levels/index.ts';
import { applyPose, strokePose } from '../src/shared/levels/motion.ts';
import { Btn } from '../src/shared/types.ts';

const q = new URLSearchParams(location.search);
const p = { name: q.get('name') ?? 'Dev', seal: 0 };
const g = document.querySelector('canvas')!.getContext('2d')!;
const pre = document.querySelector('pre')!;
const log: string[] = [];
const keys = new Set<string>();
const KEY: Record<string, number> = { KeyA: Btn.Left, KeyD: Btn.Right, KeyW: Btn.Jump, Space: Btn.Jump, KeyS: Btn.Down, KeyJ: Btn.Attack, KeyK: Btn.Block, KeyE: Btn.Throw };
addEventListener('keydown', (e) => keys.add(e.code));
addEventListener('keyup', (e) => keys.delete(e.code));
let aim = 0;
addEventListener('mousemove', (e) => (aim = Math.atan2(e.clientY - 270, e.clientX - 480)));

const code = q.get('join');
const mode = q.get('mode') ?? 'create';
let s: Session;
try {
  s = code
    ? await net.join(p, code)
    : mode === 'local'
      ? net.local({ profile: p, bots: [{ skill: 1 }, { skill: 1 }], autostart: true, target: 3 })
      : mode === 'title'
        ? net.local({ profile: null, bots: [{ skill: 1 }, { skill: 2 }], autostart: true, target: 99, level: LEVELS.findIndex((l) => l.pool === 'title') })
        : mode === 'quick'
          ? await net.quick(p)
          : await net.create(p, {});
} catch (e) {
  pre.textContent = 'ERROR ' + (e as Error).message;
  throw e;
}
for (const k of ['closed', 'reconnecting', 'reconnected', 'emote'] as const) s.on(k, (e) => log.push(k + ' ' + JSON.stringify(e ?? '')));
Object.assign(window, { s, log });

const at = { x: 0, y: 0 };
const pose = { cx: 0, cy: 0, rot: 0, tx: 0, ty: 0 };
let heard = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  let b = 0;
  for (const k of keys) b |= KEY[k] ?? 0;
  s.setInput(b, aim);
  s.update(now);
  heard += s.takeEvents().length;
  const w = s.view;
  g.setTransform(0.5, 0, 0, 0.5, 0, 0);
  g.fillStyle = '#f0e6d2';
  g.fillRect(0, 0, 1920, 1080);
  g.lineCap = 'round';
  for (const st of LEVELS[w.level]!.strokes) {
    strokePose(st.motion, w.levelT, pose);
    for (let i = 0; i + 5 < st.pts.length; i += 3) {
      if (!w.chunks[st.chunk0 + i / 3]) continue;
      g.beginPath();
      applyPose(pose, st.pts[i]!, st.pts[i + 1]!, at);
      g.moveTo(at.x, at.y);
      applyPose(pose, st.pts[i + 3]!, st.pts[i + 4]!, at);
      g.lineTo(at.x, at.y);
      g.lineWidth = st.pts[i + 2]! * 2;
      g.strokeStyle = st.mat === 4 ? '#c8301c' : '#17130f';
      g.stroke();
    }
  }
  for (const f of w.players) {
    if (!f.active || !f.alive) continue;
    g.fillStyle = '#' + PIGMENTS[f.slot]!.hex.toString(16).padStart(6, '0');
    g.fillRect(f.x - 19, f.y - 46, 38, 92);
    g.fillRect(f.x + Math.cos(f.aim) * 40 - 6, f.y - 15 + Math.sin(f.aim) * 40 - 6, 12, 12);
  }
  g.fillStyle = '#555';
  for (const x of w.projectiles) if (x.stuck < 0) g.fillRect(x.x - 8, x.y - 8, 16, 16);
  for (const x of w.pickups) g.fillRect(x.x - 12, x.y - 18, 24, 36);
  pre.textContent = `${s.kind} ${s.room.code} slot ${s.slot} host ${s.room.host} phase ${w.phase} round ${w.round} level ${LEVELS[w.level]!.id}
rtt ${s.stats.rtt.toFixed(1)} jitter ${s.stats.jitter.toFixed(1)} lead ${s.stats.lead} error ${s.stats.error.toFixed(2)} events ${heard}
${s.room.members.map((m) => `${m.slot}:${m.name}${m.bot ? '*' : ''}${m.connected ? '' : ' (away)'} ${m.ping}ms`).join('  ')} ${s.room.startsIn !== undefined ? 'starts in ' + s.room.startsIn : ''}
${log.slice(-4).join('\n')}`;
}
requestAnimationFrame(frame);
