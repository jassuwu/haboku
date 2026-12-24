/**
 * Every screen and state of the UI over a still sheet of mock paper.
 *
 *   /dev/ui.html            title
 *   /dev/ui.html?s=<state>  see STATES
 *   &log=1                  print the actions the UI asks for
 *   &touch=1                pretend the last input was a finger
 */
import { createUI } from '../src/client/ui/index.ts';
import type { PaintingCard, UIActions } from '../src/client/ui/api.ts';
import { PIGMENTS } from '../src/shared/identity.ts';
import { makeRng } from '../src/shared/rng.ts';
import { Phase, type Member, type PlayerState, type RoomInfo, type World } from '../src/shared/types.ts';

const q = new URLSearchParams(location.search);
const state = q.get('s') ?? 'title';

// ---------------------------------------------------------------- mock paper

const canvas = document.querySelector<HTMLCanvasElement>('#ink')!;
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
function blot(g: CanvasRenderingContext2D, x: number, y: number, r: number, c: string, rnd: () => number) {
  g.fillStyle = c;
  for (let i = 0; i < 26; i++) {
    const a = rnd() * 6.28;
    const d = r * rnd() ** 0.5 * (i < 10 ? 0.6 : 2);
    g.beginPath();
    g.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, r * (i < 10 ? 0.6 : 0.12) * rnd(), r * (i < 10 ? 0.5 : 0.1) * rnd(), a, 0, 6.3);
    g.fill();
  }
}
async function paintStage(c: HTMLCanvasElement, w: number, h: number, word: string, seed: number, size: number, cy: number) {
  await document.fonts.load('100px "Yuji Boku"', word);
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const rnd = makeRng(seed);
  g.fillStyle = '#f0e6d2';
  g.fillRect(0, 0, w, h);
  g.globalAlpha = 0.09;
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += w / 14) g.lineTo(x, h * (0.45 + i * 0.07) + rnd() * h * 0.12);
    g.lineTo(w, h);
    g.fill();
  }
  g.globalAlpha = 0.95;
  g.fillStyle = '#1c1712';
  g.font = `${size}px "Yuji Boku", "Hiragino Mincho ProN", serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(word, w / 2, cy);
  g.globalAlpha = 0.88;
  for (let i = 0; i < 9; i++) blot(g, w * (0.12 + 0.76 * rnd()), h * (0.2 + 0.7 * rnd()), size * (0.02 + 0.06 * rnd()), hex(PIGMENTS[Math.floor(rnd() * 6)]!.deep), rnd);
}
const dpr = Math.min(2, devicePixelRatio);
const [W, H] = [innerWidth * dpr, innerHeight * dpr];
if (/title|join|seals|practice|invite|wait|error|credits|controls-t|settings-t/.test(state)) void paintStage(canvas, W, H, '破墨', 5, Math.min(W * 0.36, H * 0.6), H * 0.36);
else void paintStage(canvas, W, H, '山', 9, H * 0.86, H * 0.5);

// ---------------------------------------------------------------- mock people

const NAMES = ['Taro', 'Mika', 'Inky Tanuki', 'Jo', 'さくら', 'Uncle Octopus'];
const member = (slot: number, o: Partial<Member> = {}): Member => ({
  slot, name: NAMES[slot]!, seal: [0, 7, 2, 9, 10, 3][slot]!, bot: false, skill: 1, ready: slot % 2 === 1, connected: true, ping: [12, 38, 71, 24, 164, 45][slot]!, ...o,
});
function room(n: number, o: Partial<RoomInfo> = {}): RoomInfo {
  return { code: 'KZRT', host: 0, members: Array.from({ length: n }, (_, i) => member(i)), settings: { target: 5, isPublic: false }, ...o };
}
const player = (slot: number, n: number): PlayerState => ({
  slot, active: slot < n ? 1 : 0, alive: 1, hp: 100, x: 0, y: 0, vx: 0, vy: 0, facing: 1, aim: 0, buttons: 0, onGround: 1, groundStroke: 0, wall: 0, coyote: 0, jumpBuf: 0,
  airT: 0, groundT: 0, act: 0, actT: 0, actDur: 0, actN: 0, cool: 0, charge: 0, weapon: 0, ammo: 0, blockT: 0, guard: 1, stun: 0, tumble: 0, freeze: 0, burn: 0, burnBy: -1, inv: 0,
  lastHitBy: -1, lastHitT: 0, wins: 0, kills: 0, deaths: 0,
});
function world(phase: number, n: number, target = 5): World {
  return {
    tick: 0, rng: 1, phase, phaseT: 0, ts: 1, level: 0, levelT: 0, round: 4, target, winner: -1, players: Array.from({ length: 6 }, (_, i) => player(i, n)),
    projectiles: [], pickups: [], paint: [], chunks: new Uint8Array(0), hz: [0, 0, 0, 0, 0, 0, 0, 0], dropIn: 0, nextId: 1,
  };
}

// ---------------------------------------------------------------- run

const log = (k: string) => (...a: unknown[]) => {
  (window as any).calls = [...((window as any).calls ?? []), [k, ...a]];
  if (q.has('log')) console.log(k, ...a);
};
const kinds = ['create', 'join', 'quick', 'practice', 'leave', 'ready', 'start', 'addBot', 'kick', 'settings', 'emote', 'rematch', 'savePainting', 'sharePainting', 'audioSettings', 'sound'] as const;
const actions = Object.fromEntries(kinds.map((k) => [k, log(k)])) as unknown as UIActions;
if (state.startsWith('invite')) history.replaceState(null, '', `/r/KZRT${location.search}`);
/** What the server says about the room on the letter. 'silent' never answers. */
const NEWS: Record<string, object | number> = {
  invite: { host: 'Aki', players: 2, max: 6, playing: false },
  'invite-long': { host: 'Uncle Octopus', players: 4, max: 6, playing: true },
  'invite-full': { host: 'Aki', players: 6, max: 6, playing: true },
  'invite-gone': 404,
  'invite-silent': 500,
};
const realFetch = window.fetch.bind(window);
window.fetch = async (url, o) => {
  if (!String(url).startsWith('/api/room/')) return realFetch(url, o);
  const n = (window as any).news ?? NEWS[state] ?? 404;
  return typeof n === 'number' ? new Response('Not found.', { status: n }) : Response.json(n);
};
if (!localStorage.getItem('haboku.profile') || q.has('fresh')) localStorage.setItem('haboku.profile', JSON.stringify({ name: 'Inky Tanuki', seal: 7 }));

const ui = createUI(document.querySelector('#ui')!, actions);
Object.assign(window, { ui });
const calm = { rtt: 34, jitter: 3, lead: 6, error: 0 };
const click = (label: string) => [...document.querySelectorAll('button')].find((b) => b.offsetParent && b.textContent?.includes(label))?.click();
if (q.has('touch')) dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));

function play(w: World, r: RoomInfo, me: number, stats = calm) {
  ui.show('playing');
  ui.room(r, me);
  const frame = () => {
    ui.hud(w, me, stats);
    ui.touch();
    requestAnimationFrame(frame);
  };
  frame();
}

async function paintings(n: number): Promise<PaintingCard[]> {
  const words = [['山', 'Mountain'], ['川', 'River'], ['月', 'Moon'], ['森', 'Forest'], ['門', 'Gate'], ['雨', 'Rain'], ['火', 'Fire'], ['竹', 'Bamboo'], ['風', 'Wind']] as const;
  return Promise.all(Array.from({ length: n }, async (_, i) => {
    const c = document.createElement('canvas');
    const [k, meaning] = words[i % words.length]!;
    await paintStage(c, 1200, 675, k, i * 7 + 3, 560, 340);
    const url = URL.createObjectURL(await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!))));
    return { url, round: i + 1, kanji: k, meaning, winner: i === 2 ? -1 : [1, 0, 1, 1, 0, 1, 2, 1, 1][i % 9]! };
  }));
}
async function gallery(n: number, canRematch: boolean, people = 4) {
  const w = world(Phase.MatchEnd, people);
  w.winner = 1;
  w.players[0]!.wins = 3;
  w.players[1]!.wins = 5;
  w.players[2]!.wins = 1;
  [7, 9, 4, 1, 3, 2].forEach((k, i) => (w.players[i]!.kills = k));
  const r = room(people);
  play(w, r, 0);
  ui.results({ room: r, world: w, mySlot: 0, paintings: await paintings(n), canRematch });
}
function fight(edit: (w: World) => void, n = 6, target = 5, stats = calm) {
  const w = world(Phase.Fight, n, target);
  [2, 4, 0, 1, 3, 0].forEach((k, i) => (w.players[i]!.wins = k));
  w.players[2]!.alive = 0;
  w.players[4]!.alive = 0;
  w.players[0]!.weapon = 1;
  w.players[0]!.ammo = 6;
  edit(w);
  play(w, room(n), 0, stats);
  return w;
}

const STATES: Record<string, () => unknown> = {
  title: () => 0,
  'title-join': () => {
    const i = document.querySelector<HTMLInputElement>('#ui-code')!;
    i.focus();
    i.value = 'kz';
    i.dispatchEvent(new Event('input'));
  },
  seals: () => document.querySelector<HTMLElement>('.sign-seal')!.click(),
  practice: () => click('Practice'),
  invite: () => 0,
  'invite-long': () => 0,
  'invite-full': () => 0,
  'invite-gone': () => 0,
  'invite-silent': () => 0,
  wait: () => ui.show('connecting', 'Opening a room'),
  error: () => ui.error('The server is not answering. Check your connection, then try again.'),
  'error-code': () => {
    const i = document.querySelector<HTMLInputElement>('#ui-code')!;
    i.value = 'kzrt';
    i.dispatchEvent(new Event('input'));
    click('Join');
    ui.error('No room called KZRT. Check the letters with your friend.');
  },
  'settings-title': () => click('Settings'),
  controls: () => click('Controls'),
  credits: () => click('Credits'),
  lobby: () => play(world(Phase.Lobby, 1), room(1), 0),
  'lobby-host': () => play(world(Phase.Lobby, 4), room(4, { members: [member(0), member(1), member(2), member(3, { bot: true, skill: 2, name: 'Rude Heron', ping: 0 })] }), 0),
  'lobby-guest': () => play(world(Phase.Lobby, 3), room(3), 2),
  'lobby-ready': () => play(world(Phase.Lobby, 6), room(6, { members: [0, 1, 2, 3, 4, 5].map((i) => member(i, { ready: true, connected: i !== 3 })) }), 2),
  'lobby-count': () => {
    const r = room(3, { settings: { target: 5, isPublic: true }, startsIn: 12 });
    play(world(Phase.Lobby, 3), r, 2);
    if (q.has('run')) setInterval(() => ui.room({ ...r, startsIn: Math.max(0, --r.startsIn!) }, 2), 1000);
  },
  'lobby-count-host': () => play(world(Phase.Lobby, 3), room(3, { startsIn: 3 }), 0),
  'lobby-practice': () => play(world(Phase.Lobby, 3), room(3, { code: '', members: [member(0), member(1, { bot: true, name: 'Rude Heron', ping: 0 }), member(2, { bot: true, name: 'Soup Monk', ping: 0 })] }), 0),
  fight: () => fight(() => 0),
  'fight-ten': () => fight((w) => ((w.players[1]!.wins = 9), (w.players[0]!.weapon = 9), (w.players[0]!.ammo = 48)), 6, 10),
  'fight-hold': () => {
    localStorage.removeItem('haboku.held');
    fight((w) => ((w.players[0]!.weapon = 3), (w.players[0]!.ammo = 7)), 3);
  },
  'fight-dry': () => fight((w) => ((w.players[0]!.weapon = 13), (w.players[0]!.ammo = 0)), 2),
  'fight-slow': () => fight(() => 0, 3, 5, { rtt: 312, jitter: 20, lead: 20, error: 4 }),
  'fight-lost': () => {
    fight(() => 0, 3);
    ui.show('connecting');
  },
  menu: () => {
    fight(() => 0);
    click('Menu');
  },
  'emote-toast': () => {
    fight(() => 0, 4);
    ui.emote(1, 1);
    ui.toast('Mika joined the room');
    setInterval(() => ui.emote(1, 1), 1200);
  },
  results: () => gallery(8, true),
  'results-four': () => gallery(4, true, 2),
  'results-five': () => gallery(5, false, 3),
  'results-many': () => gallery(25, true, 6),
  'results-few': () => gallery(3, false, 6),
  'results-look': async () => {
    await gallery(5, true);
    document.querySelectorAll<HTMLElement>('.scroll-open')[1]!.click();
  },
};
await STATES[state]?.();
document.title = `UI: ${state}`;
export {};
