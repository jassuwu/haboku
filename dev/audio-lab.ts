/** Renders the real engine offline, so sounds, music and whole fights can be measured without ears. */
import type { MusicState, Sfx, Voice } from '../src/client/audio/api.ts';
import type { Bank } from '../src/client/audio/bank.ts';
import { createEngine, type Engine } from '../src/client/audio/engine.ts';
import { loudness, type Sound } from '../src/client/audio/loudness.ts';
import { PIECES, type Playing } from '../src/client/audio/music/score.ts';
import { createMixer } from '../src/client/audio/mixer.ts';
import { createSequencer } from '../src/client/audio/music/sequencer.ts';
import type { Manifest } from '../src/client/audio/manifest.ts';
import { seeded } from '../src/client/audio/synth/kit.ts';

export function wav(b: AudioBuffer, gain = 1, from = 0, to = b.duration): Uint8Array {
  const ch = b.numberOfChannels;
  const i0 = Math.floor(from * b.sampleRate);
  const n = Math.min(b.length, Math.ceil(to * b.sampleRate)) - i0;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 4));
  const text = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  out.setUint32(4, 36 + n * ch * 4, true);
  text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 3, true);
  out.setUint16(22, ch, true);
  out.setUint32(24, b.sampleRate, true);
  out.setUint32(28, b.sampleRate * ch * 4, true);
  out.setUint16(32, ch * 4, true);
  out.setUint16(34, 32, true);
  text(36, 'data');
  out.setUint32(40, n * ch * 4, true);
  for (let c = 0; c < ch; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) out.setFloat32(44 + (i * ch + c) * 4, d[i0 + i] * gain, true);
  }
  return new Uint8Array(out.buffer);
}

export const base64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};

export const soundWav = (s: Sound) => wav(s.buffer, s.gain, s.at, s.end);

/** Where the settings menu starts. */
export const DEFAULTS = { master: 0.8, music: 0.7, sfx: 1, voice: 0.9 };

/** Runs `script(engine, t)` every 20 ms of virtual time. */
export async function renderEngine(bank: Bank, manifest: Manifest, dur: number, script: (e: Engine, t: number) => void, seed = 7): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(dur * 48000), 48000);
  const e = createEngine(ctx, bank, manifest, () => ctx.currentTime, seeded(seed));
  e.volumes(DEFAULTS);
  const step = () => {
    script(e, ctx.currentTime);
    e.pump();
  };
  step();
  for (let t = 0.02; t < dur - 0.02; t += 0.02) void ctx.suspend(t).then(() => (step(), ctx.resume()));
  return ctx.startRendering();
}

/** One instrument of a piece at a time, to check the balance. */
export async function stems(bank: Bank, manifest: Manifest, state: Playing, dur = 24): Promise<Record<string, number>> {
  const whole = PIECES[state];
  const seen = new Set<string>(['drone']);
  const probe = whole(seeded(7));
  for (let n = 0; n < 24; n++) for (const x of probe.bar(n)) seen.add(x.i);
  const solo = async (i: string) => {
    const only = (r: () => number) => {
      const p = whole(r);
      return { ...p, drone: i === 'drone' ? p.drone : undefined, bar: (n: number) => p.bar(n).filter((x) => x.i === i) };
    };
    // Straight out of the band, without desk or reverb: balance is all that matters here, and it is far quicker.
    const ctx = new OfflineAudioContext(2, dur * 24000, 24000);
    const seq = createSequencer({
      ctx, random: seeded(7), instruments: bank.instruments, out: ctx.destination, hall: ctx.createGain(),
      entry: (m) => manifest.music[m], track: () => undefined, pieces: { ...PIECES, [state]: only },
    });
    seq.set(state);
    seq.pump();
    for (let t = 0.1; t < dur - 0.1; t += 0.1) void ctx.suspend(t).then(() => (seq.pump(), ctx.resume()));
    const b = await ctx.startRendering();
    return [i, Math.round(loudness(b, 3) * 10) / 10] as const;
  };
  return Object.fromEntries(await Promise.all([...seen].map(solo)));
}

/** Cents off, by autocorrelation around the expected period. */
export function cents(d: Float32Array, rate: number, hz: number, from = 0.15, len = 0.25): number {
  const i0 = Math.floor(from * rate);
  const n = Math.floor(len * rate);
  const p = rate / hz;
  const corr = (lag: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += d[i0 + i] * d[i0 + i + lag];
    return s;
  };
  // Several periods out, a small error becomes easy to see.
  const k = Math.max(1, Math.floor((0.03 * rate) / p));
  let best = 0;
  let at = 0;
  const lo = Math.round(k * p * 0.985);
  const hi = Math.round(k * p * 1.015) + 1;
  for (let l = lo; l <= hi; l++) {
    const c = corr(l);
    if (c > best) (best = c), (at = l);
  }
  const [a, b, c] = [corr(at - 1), best, corr(at + 1)];
  const exact = at + (0.5 * (a - c)) / (a - 2 * b + c);
  return 1200 * Math.log2((k * p) / exact);
}

/** The desk by itself: what a quiet, a loud and an absurd tone come out as, in dBFS peak. */
export async function desk(): Promise<string> {
  const out: string[] = [];
  for (const level of [-40, -26, -12, 0, 12]) {
    const ctx = new OfflineAudioContext(2, 48000, 48000);
    const mix = createMixer(ctx);
    const o = new OscillatorNode(ctx, { frequency: 440 });
    o.connect(new GainNode(ctx, { gain: 10 ** (level / 20) })).connect(mix.sfx);
    o.start();
    const b = await ctx.startRendering();
    const d = b.getChannelData(0).subarray(24000);
    out.push(`${level}->${(20 * Math.log10(d.reduce((m, v) => Math.max(m, Math.abs(v)), 0))).toFixed(1)}`);
  }
  return out.join('  ');
}

export const cues = (list: readonly (readonly [number, (e: Engine) => void])[]) => {
  let i = 0;
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  return (e: Engine, t: number) => {
    while (i < sorted.length && sorted[i][0] <= t) sorted[i++][1](e);
  };
};

export const music = (list: readonly (readonly [number, MusicState])[]) => cues(list.map(([t, s]) => [t, (e) => e.music(s)] as const));

/** Six players, everything going off: a round as the director would call it. */
export function brawl(seed = 3, withMusic = true, len = 16) {
  const r = seeded(seed);
  const list: [number, (e: Engine) => void][] = [];
  const at = (t: number, f: (e: Engine) => void) => list.push([t, f]);
  const sfx = (t: number, n: Sfx, gain = 1, rate = 1) => at(t, (e) => e.play(n, { pan: r() * 1.4 - 0.7, gain, rate }));
  const say = (t: number, v: Voice) => at(t, (e) => e.voice(v));
  if (withMusic) at(0, (e) => e.music('fight'));
  say(0.1, 'round_3');
  for (let i = 0; i < 6; i++) sfx(0.2 + i * 0.22, 'brush_stroke', 0.55);
  sfx(1.8, 'taiko');
  say(1.85, 'hajime');
  for (let p = 0; p < 6; p++) {
    for (let t = 2 + r() * 0.6; t < len; t += 0.18 + r() * 0.5) {
      const x = r();
      if (x < 0.22) sfx(t, 'jump', 0.45), sfx(t + 0.55, 'land', 0.5);
      else if (x < 0.4) sfx(t, 'whoosh', 0.5), r() < 0.5 && sfx(t + 0.06, r() < 0.3 ? 'punch_heavy' : 'punch', 0.8);
      else if (x < 0.56) sfx(t, 'slash', 0.75), r() < 0.45 && (sfx(t + 0.07, 'slash_hit', 0.9), sfx(t + 0.08, 'splat', 0.6));
      else if (x < 0.62) sfx(t, 'block', 0.8);
      else if (x < 0.65) sfx(t, 'parry'), say(t, 'mikiri');
      else if (x < 0.68) sfx(t, 'clash');
      else if (x < 0.74) sfx(t, 'bow_release', 0.9), sfx(t + 0.4, 'arrow_stick', 0.6);
      else if (x < 0.77) sfx(t, 'teppo', 0.9);
      else if (x < 0.81) sfx(t, 'shuriken', 0.9), sfx(t + 0.3, 'shuriken_bounce', 0.6);
      else sfx(t, 'step', 0.22);
    }
  }
  for (let t = 4; t < 9; t += 0.1) sfx(t, 'dokyu', 0.9);
  for (const t of [5.2, 8.4, 11.1]) sfx(t, 'explosion');
  sfx(10, 'thunder');
  sfx(12.2, 'dragon');
  say(12.25, 'ryu');
  sfx(7, 'death');
  sfx(13.8, 'death');
  say(14, 'ippon');
  for (let t = 5; t < 8; t += 0.02) at(t, (e) => (e.loop('flame', 'a', true, { pan: -0.4 }), e.loop('flame', 'b', true, { pan: 0.5, gain: 0.6 })));
  return cues(list);
}
