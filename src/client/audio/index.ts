import type { Audio, CreateAudio, MusicState, Voice } from './api.ts';
import { createBank, type Bank } from './bank.ts';
import { createEngine, type Engine } from './engine.ts';
import { loadManifest, type Manifest } from './manifest.ts';

export type { Audio, CreateAudio, MusicState, Sfx, Voice } from './api.ts';

const PUMP_MS = 25;

/** What the soundboard may look at. Null until the first unlock. */
export interface Insides {
  ctx: AudioContext | null;
  engine: Engine | null;
  bank: Bank | null;
  manifest: Manifest | null;
}

/**
 * Sounds start rendering right away, the AudioContext waits for unlock(). Whatever goes wrong with audio on a
 * given machine, the game must never notice: every entry point swallows its errors.
 */
export function openAudio(): { audio: Audio; insides: Insides; loaded: Promise<void> } {
  const x: Insides = { ctx: null, engine: null, bank: null, manifest: null };
  const able = typeof window !== 'undefined' && typeof AudioContext !== 'undefined' && typeof OfflineAudioContext !== 'undefined';
  const clock = () => performance.now() / 1000;
  let music: MusicState = 'silence';
  let volumes: Parameters<Audio['volumes']>[0] | null = null;
  let slow = 0;
  /** Lines asked for before there was an engine to say them. */
  let early: { name: Voice; at: number }[] = [];
  let waking: Promise<void> | null = null;
  let wokeAt = -1;

  const quietly = (f: () => void) => {
    try {
      f();
    } catch (e) {
      if (import.meta.env?.DEV) console.warn('[audio]', e);
    }
  };

  const assemble = () => {
    if (!x.ctx || !x.bank || !x.manifest || x.engine) return;
    const e = (x.engine = createEngine(x.ctx, x.bank, x.manifest, clock));
    if (volumes) e.volumes(volumes);
    e.music(music);
    e.slowmo(slow);
    for (const l of early) if (clock() - l.at < 2) e.voice(l.name);
    early = [];
    setInterval(() => quietly(() => x.ctx!.state === 'running' && e.pump()), PUMP_MS);
  };

  const loaded = able
    ? loadManifest().then((m) => {
        x.manifest = m;
        x.bank = createBank(m);
        quietly(assemble);
        return x.bank.ready;
      }).catch(() => {})
    : Promise.resolve();

  /** Sound asked of a stopped clock would all come out at once when it starts again. */
  const listening = () => !!x.ctx && !!x.engine && !document.hidden && (x.ctx.state === 'running' || clock() - wokeAt < 0.4);

  const wake = (): Promise<void> => {
    const ctx = x.ctx!;
    if (ctx.state === 'running' || ctx.state === 'closed') return Promise.resolve();
    if (waking && clock() - wokeAt < 1) return waking;
    wokeAt = clock();
    // iOS only believes a gesture that makes a sound, so make the shortest possible one.
    const s = ctx.createBufferSource();
    s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    s.connect(ctx.destination);
    s.start();
    waking = ctx.resume().catch(() => {}).finally(() => (waking = null));
    // resume() can hang forever without a real gesture. Nobody should have to wait for that.
    return Promise.race([waking, new Promise<void>((done) => setTimeout(done, 600))]);
  };

  if (able) {
    document.addEventListener('visibilitychange', () => {
      quietly(() => {
        if (!x.ctx || x.ctx.state === 'closed') return;
        if (document.hidden) void x.ctx.suspend().catch(() => {});
        else void x.ctx.resume().catch(() => {});
      });
    });
  }

  const audio: Audio = {
    async unlock() {
      if (!able) return;
      try {
        if (!x.ctx) {
          x.ctx = new AudioContext({ latencyHint: 'interactive' });
          assemble();
        }
        if (!document.hidden) await wake();
      } catch {
        // No audio device, or the browser said no. Play on in silence.
      }
    },
    play: (name, o) => listening() && quietly(() => x.engine!.play(name, o)),
    loop: (name, key, on, o) => (listening() || !on) && x.engine && quietly(() => x.engine!.loop(name, key, on, o)),
    voice(name) {
      if (x.engine) {
        if (listening()) quietly(() => x.engine!.voice(name));
      } else if (able) early = [...early.slice(-3), { name, at: clock() }];
    },
    music(state) {
      music = state;
      if (x.engine) quietly(() => x.engine!.music(state));
    },
    slowmo(amount) {
      slow = amount;
      if (x.engine) quietly(() => x.engine!.slowmo(amount));
    },
    volumes(v) {
      volumes = { master: v.master, music: v.music, sfx: v.sfx, voice: v.voice };
      if (x.engine) quietly(() => x.engine!.volumes(volumes!));
    },
  };
  return { audio, insides: x, loaded };
}

export const createAudio: CreateAudio = () => openAudio().audio;
