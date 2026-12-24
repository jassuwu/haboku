import type { MusicState, Sfx, Voice } from '../src/client/audio/api.ts';
import { openAudio } from '../src/client/audio/index.ts';
import { loudness } from '../src/client/audio/loudness.ts';
import type { Sound } from '../src/client/audio/loudness.ts';
import { base64, brawl, cents, cues, DEFAULTS, desk, music, renderEngine, soundWav, stems, wav } from './audio-lab.ts';
import { blow } from '../src/client/audio/synth/flute.ts';
import { koto, midiHz, shamisen } from '../src/client/audio/synth/strings.ts';

const { audio, insides, loaded } = openAudio();
const $ = (id: string) => document.getElementById(id)!;

const GROUPS: Record<string, Sfx[]> = {
  'Body': ['jump', 'walljump', 'land', 'step', 'fall', 'death'],
  'Fists': ['punch', 'punch_heavy', 'kick', 'whoosh', 'throw'],
  'Blades': ['slash', 'slash_hit', 'thrust', 'pierce', 'clash', 'parry', 'block', 'deflect'],
  'Bows, guns, small iron': ['bow_draw', 'bow_release', 'arrow_stick', 'teppo', 'dokyu', 'shuriken', 'shuriken_bounce', 'chain_throw', 'chain_hit'],
  'Powder, wind, fire, sky': ['bomb_throw', 'bomb_fuse', 'explosion', 'gust', 'flame', 'ignite', 'thunder_charge', 'thunder', 'dragon'],
  'Talismans and ink': ['pickup', 'drop', 'empty', 'break', 'splat', 'splash', 'paint', 'brush_stroke', 'brush_big', 'stamp', 'paper'],
  'Stagecraft': ['telegraph', 'taiko', 'taiko_roll', 'gong'],
  'Menus': ['ui_hover', 'ui_press', 'ui_back', 'ui_error'],
};
const LOOPS = new Set<Sfx>(['bow_draw', 'bomb_fuse', 'flame', 'thunder_charge', 'paint']);
const VOICES: Voice[] = ['title', 'welcome', 'round_1', 'round_2', 'round_3', 'round_4', 'round_5', 'round_n', 'final_round', 'hajime', 'ippon', 'aiuchi', 'shobu_ari', 'double_kill', 'triple_kill', 'mikiri', 'ryu', 'match_point', 'last_two', 'victory', 'defeat'];
const MUSIC: MusicState[] = ['title', 'lobby', 'fight', 'clutch', 'final', 'results', 'silence'];

// ------------------------------------------------------------ desk

const vol = { ...DEFAULTS };
for (const k of ['master', 'music', 'sfx', 'voice', 'slow'] as const) {
  const l = document.createElement('label');
  l.innerHTML = `${k}<input type="range" min="0" max="1" step="0.01" value="${k === 'slow' ? 0 : vol[k]}">`;
  l.querySelector('input')!.oninput = (e) => {
    const v = Number((e.target as HTMLInputElement).value);
    if (k === 'slow') audio.slowmo(v);
    else audio.volumes(Object.assign(vol, { [k]: v }));
  };
  $('desk').append(l);
}
audio.volumes(vol);

const drawn: [HTMLElement, 'sfx' | 'voice', Sfx | Voice][] = [];
function pad(parent: HTMLElement, label: string, act: (e: PointerEvent | null, on: boolean) => void, hold = false): HTMLButtonElement {
  const b = document.createElement('button');
  b.innerHTML = `<i></i>${label}`;
  b.onpointerdown = (e) => void audio.unlock().then(() => act(e, true));
  if (hold) for (const ev of ['pointerup', 'pointerleave', 'pointercancel'] as const) b.addEventListener(ev, (e) => act(e as PointerEvent, false));
  b.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && void audio.unlock().then(() => act(null, true));
  if (hold) b.onkeyup = () => act(null, false);
  parent.append(b);
  return b;
}

for (const [title, list] of Object.entries(GROUPS)) {
  const s = document.createElement('section');
  s.innerHTML = `<h2>${title}</h2><div class="grid"></div>`;
  $('groups').append(s);
  const grid = s.lastElementChild as HTMLElement;
  for (const name of list) {
    let timer = 0;
    const b = LOOPS.has(name)
      ? pad(grid, `${name} (hold)`, (_, on) => {
          clearInterval(timer);
          const t0 = performance.now();
          if (on) timer = window.setInterval(() => audio.loop(name, 'pad', true, { rate: name === 'flame' || name === 'paint' ? 1 : Math.min(1.25, 0.9 + (performance.now() - t0) / 2000) }), 16);
          else audio.loop(name, 'pad', false);
        }, true)
      // Where you press is where it sounds: left edge left, right edge right.
      : pad(grid, name, (e) => audio.play(name, { pan: e ? ((e.offsetX / b.offsetWidth) * 2 - 1) * 0.7 : 0 }));
    drawn.push([b, 'sfx', name]);
  }
}
for (const v of VOICES) drawn.push([pad($('voice'), v, () => audio.voice(v)), 'voice', v]);
const tunes = MUSIC.map((m) => [m, pad($('music'), m, () => audio.music(m))] as const);

let scene = 0;
function perform(script: ReturnType<typeof cues>, len: number) {
  clearInterval(scene);
  const t0 = performance.now();
  scene = window.setInterval(() => {
    const t = (performance.now() - t0) / 1000;
    script(insides.engine!, t);
    if (t > len) clearInterval(scene);
  }, 16);
}
const crossbows = () => cues(Array.from({ length: 180 }, (_, i) => [i / 60, (e) => i % 6 < 3 && e.play('dokyu', { gain: 0.9, pan: (i % 3) - 1 })] as const));
const slowDeath = () => cues([
  [0, (e) => e.music('fight')], [5, (e) => (e.play('slash'), e.play('slash_hit'))], [5.02, (e) => e.play('death')], [5.1, (e) => e.voice('ippon')],
  ...Array.from({ length: 150 }, (_, i) => [5 + i / 60, (e: { slowmo(a: number): void }) => e.slowmo(0.8 * (1 - i / 149) ** 0.7)] as const),
  [8.4, (e) => e.play('stamp')], [9.4, (e) => e.voice('round_4')], [10.9, (e) => (e.play('taiko'), e.voice('hajime'))],
]);
pad($('scenes'), 'six-player brawl', () => perform(brawl(), 16));
pad($('scenes'), 'three repeaters', () => perform(crossbows(), 3));
pad($('scenes'), 'killing blow', () => perform(slowDeath(), 13));
pad($('scenes'), 'stop', () => (clearInterval(scene), audio.music('silence'), audio.slowmo(0)));

// ------------------------------------------------------------ look

function thumb(c: HTMLCanvasElement, s: Sound) {
  const g = c.getContext('2d')!;
  c.width = 260;
  c.height = 52;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = getComputedStyle(document.body).color;
  const d = s.buffer.getChannelData(0);
  const step = d.length / c.width;
  for (let x = 0; x < c.width; x++) {
    let m = 0;
    for (let i = Math.floor(x * step); i < (x + 1) * step; i++) m = Math.max(m, Math.abs(d[i]));
    const h = Math.max(1, Math.pow(Math.min(1, m * s.gain), 0.6) * 50);
    g.fillRect(x, 26 - h / 2, 1.4, h);
  }
}
function label() {
  for (const [b, kind, name] of drawn) {
    const set = kind === 'sfx' ? insides.bank?.sfx(name as Sfx) : insides.bank?.voice(name as Voice);
    if (!set?.length) continue;
    const src = insides.bank!.source(kind, name);
    b.classList.toggle('file', src === 'file');
    b.querySelector('i')!.textContent = `${src === 'file' ? 'rec ' : ''}${set.length > 1 ? `×${set.length}` : ''}`;
    let c = b.querySelector('canvas');
    if (!c) b.append((c = document.createElement('canvas')));
    thumb(c, set[0]);
  }
}
let analyser: AnalyserNode | null = null;
const wave = new Float32Array(1024);
function frame() {
  requestAnimationFrame(frame);
  const e = insides.engine;
  if (!e || !insides.ctx) return;
  if (!analyser) {
    analyser = insides.ctx.createAnalyser();
    analyser.fftSize = 2048;
    e.parts.mix.sfx.connect(analyser);
    e.parts.mix.music.connect(analyser);
    e.parts.mix.voice.connect(analyser);
  }
  analyser.getFloatTimeDomainData(wave);
  const c = $('scope') as HTMLCanvasElement;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  g.lineWidth = 3;
  g.beginPath();
  wave.forEach((v, i) => g.lineTo((i / wave.length) * c.width, c.height / 2 - v * c.height * 0.48));
  g.stroke();
  const m = e.parts.score.info;
  $('state').textContent = `${m.state} ${m.bpm} bpm, bar ${m.bar}${m.pending ? ` → ${m.pending}` : ''}\n${e.parts.sfx.voices} effects sounding\nannouncer: ${e.parts.announcer.speaking ?? 'quiet'}\n${insides.ctx.state}, ${insides.ctx.sampleRate} Hz`;
  for (const [s, b] of tunes) b.classList.toggle('on', s === m.state);
}

const t0 = performance.now();
const lab = {
  ready: false,
  loadMs: 0,
  names: (kind: 'sfx' | 'voice') => (kind === 'sfx' ? Object.values(GROUPS).flat() : VOICES),
  sound: (kind: 'sfx' | 'voice', n: string) =>
    (kind === 'sfx' ? insides.bank!.sfx(n as Sfx) : insides.bank!.voice(n as Voice))!.map((s, i) => ({ wav: i ? '' : base64(soundWav(s)), gain: s.gain, lufs: loudness(s.buffer) + 20 * Math.log10(s.gain) })),
  sounds: (kind: 'sfx' | 'voice', only: string[] | null) => lab.names(kind).filter((n) => !only || only.includes(n)).map((n) => ({ n, takes: lab.sound(kind, n) })),
  music: async (list: [number, MusicState][], dur: number) => wav(await renderEngine(insides.bank!, insides.manifest!, dur, music(list))),
  brawl: async () => wav(await renderEngine(insides.bank!, insides.manifest!, 17, brawl())),
  brawlDry: async () => wav(await renderEngine(insides.bank!, insides.manifest!, 17, brawl(3, false))),
  menu: async () => wav(await renderEngine(insides.bank!, insides.manifest!, 8, cues([[0, (e) => e.music('title')], [1, (e) => e.play('ui_hover', { gain: 0.35 })], [1.5, (e) => e.play('ui_press', { gain: 0.8 })], [2.5, (e) => e.play('ui_back', { gain: 0.8 })], [3.5, (e) => e.play('ui_error', { gain: 0.8 })], [4.5, (e) => e.play('stamp')], [5.5, (e) => e.voice('welcome')]]))),
  slow: async () => wav(await renderEngine(insides.bank!, insides.manifest!, 13, slowDeath())),
  stems: (s: Exclude<MusicState, 'silence'>) => stems(insides.bank!, insides.manifest!, s),
  desk,
  /** Is everything in tune? Cents off, per note. */
  async tuning() {
    const out: Record<string, string[]> = { shamisen: [], koto: [], shaku: [] };
    const t = performance.now();
    for (let m = 38; m <= 86; m++) {
      const c = [shamisen(m), koto(m)].map((b) => cents(b.getChannelData(0), b.sampleRate, midiHz(m)));
      if (m <= 79) out.shamisen.push(`${m}:${c[0].toFixed(1)}`);
      if (m >= 50) out.koto.push(`${m}:${c[1].toFixed(1)}`);
    }
    const ms = (performance.now() - t) / 98;
    for (const m of [62, 67, 69, 74, 81, 87]) {
      const ctx = new OfflineAudioContext(1, 48000 * 2, 48000);
      blow(ctx, ctx.destination, { at: 0.05, notes: [{ t: 0, d: 1.6, p: m }] });
      const b = await ctx.startRendering();
      out.shaku.push(`${m}:${cents(b.getChannelData(0), 48000, midiHz(m), 0.5, 0.25).toFixed(1)}`);
    }
    return { ...out, msPerString: ms.toFixed(1) };
  },
  audio,
  insides,
};
Object.assign(window, { lab });
void loaded.then(() => {
  lab.loadMs = performance.now() - t0;
  lab.ready = true;
  label();
  $('state').textContent = `${Math.round(lab.loadMs)} ms to render everything.\nPress anything.`;
});
frame();
