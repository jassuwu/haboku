/** Everything that needs a running AudioContext. Works on an OfflineAudioContext too, which is how it is tested. */
import type { Audio, MusicState } from './api.ts';
import { createAnnouncer, type Announcer } from './announcer.ts';
import type { Bank } from './bank.ts';
import type { Manifest } from './manifest.ts';
import { createMixer, type Mixer } from './mixer.ts';
import { createSequencer, type Sequencer } from './music/sequencer.ts';
import { createSfx, type SfxPlayer } from './sfx.ts';

export interface Engine extends Omit<Audio, 'unlock'> {
  /** Call every ~25 ms. */
  pump(): void;
  readonly parts: { mix: Mixer; sfx: SfxPlayer; announcer: Announcer; score: Sequencer };
}

export function createEngine(ctx: BaseAudioContext, bank: Bank, manifest: Manifest, clock: () => number, random: () => number = Math.random): Engine {
  const mix = createMixer(ctx);
  const sfx = createSfx(ctx, mix, bank, manifest, random);
  const announcer = createAnnouncer(ctx, mix, bank, manifest, clock, random);
  const score = createSequencer({
    ctx,
    random,
    instruments: bank.instruments,
    out: mix.music,
    hall: mix.hall,
    entry: (s) => manifest.music[s],
    track: bank.track,
  });
  return {
    play: sfx.play,
    loop: sfx.loop,
    voice: announcer.say,
    music: (s: MusicState) => score.set(s),
    slowmo(a) {
      sfx.slowmo(a);
      mix.slowmo(a);
    },
    volumes: mix.volumes,
    pump() {
      score.pump();
      announcer.pump();
      sfx.sweep();
    },
    parts: { mix, sfx, announcer, score },
  };
}
