/** public/audio/manifest.json: every number of the mix, and the recordings that replace the synth. */
import type { MusicState, Sfx, Voice } from './api.ts';

export interface SfxEntry {
  /** Paths relative to public/audio/. Empty = synthesised. Several = random variants. */
  files: string[];
  /** Mix level. 1 = as loud as the reference; recordings are loudness-matched first. */
  gain: number;
  /** Random pitch spread, 0.06 = +-6 %. */
  pitch: number;
  /** Most copies at once. */
  voices: number;
  /** 0..10. Low ones are stolen first. */
  priority: number;
  /** Shortest time between two of them, ms. */
  gap: number;
  /** Reverb send. */
  room: number;
  /** dB taken off the music while it hits. */
  duck: number;
  /** Most seconds of run-up a recording may have before the hit. Omit where the run-up is the sound, as in a swing. */
  lead?: number;
  /** Low cut in Hz, for recordings that stand on room rumble. */
  cut?: number;
  /** For sustained sounds: second from which a recording loops. Omit to loop all of it. */
  loop?: number;
}

export interface VoiceEntry {
  files: string[];
  gain: number;
  /** Higher goes first in the queue. */
  priority: number;
  /** Not worth saying after this many seconds. */
  stale: number;
  /** May cut a less important line short. */
  cuts?: boolean;
}

export interface MusicEntry {
  /** A seamless loop. Several = one is picked each time the state begins. Empty = generated. */
  files: string[];
  gain: number;
  /** Grid of the recording, so transitions land on its bars. */
  bpm?: number;
  beats?: number;
  /** Loop points in seconds. Default: the whole file. */
  loopStart?: number;
  loopEnd?: number;
}

export interface Manifest {
  sfx: Record<Sfx, SfxEntry>;
  voice: Record<Voice, VoiceEntry>;
  music: Record<Exclude<MusicState, 'silence'>, MusicEntry>;
}

const SFX: SfxEntry = { files: [], gain: 0.7, pitch: 0.05, voices: 3, priority: 5, gap: 40, room: 0.2, duck: 0 };
const VOICE: VoiceEntry = { files: [], gain: 1, priority: 5, stale: 2 };
const MUSIC: MusicEntry = { files: [], gain: 1 };

type Loose = { [G in keyof Manifest]?: Record<string, Partial<Manifest[G][keyof Manifest[G]]>> };

/** Missing sections, names or fields fall back to sane values: a half-written manifest still plays. */
export function complete(raw: unknown): Manifest {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Loose;
  const fill = <T extends { files: string[] }>(group: Record<string, Partial<T>> | undefined, base: T) =>
    new Proxy({} as Record<string, T>, {
      get(cache, name: string) {
        const e = (cache[name] ??= { ...base, ...group?.[name] });
        if (!Array.isArray(e.files)) e.files = [];
        return e;
      },
    });
  return { sfx: fill(m.sfx, SFX), voice: fill(m.voice, VOICE), music: fill(m.music, MUSIC) } as Manifest;
}

export const audioUrl = (file: string) => `${import.meta.env?.BASE_URL ?? '/'}audio/${file}`;

export async function loadManifest(): Promise<Manifest> {
  try {
    const r = await fetch(audioUrl('manifest.json'));
    return complete(r.ok ? await r.json() : null);
  } catch {
    return complete(null);
  }
}
