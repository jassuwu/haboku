/** Turns names into playable sounds. The synth stands in for everything first; recordings take over as they land. */
import type { Sfx, Voice } from './api.ts';
import { prepare, type Sound } from './loudness.ts';
import { audioUrl, type Manifest } from './manifest.ts';
import { level, type Drum, type Instruments } from './music/band.ts';
import * as D from './synth/drums.ts';
import { render, RATE, type Kit } from './synth/kit.ts';
import { PHRASES } from './synth/phrases.ts';
import { RECIPES } from './synth/recipes.ts';

export interface Bank {
  sfx(name: Sfx): Sound[] | undefined;
  voice(name: Voice): Sound[] | undefined;
  instruments(): Instruments | undefined;
  /** Decoded music loop, or undefined while loading or when the file is unusable. */
  track(file: string): AudioBuffer | undefined;
  /** Jump the queue. */
  want(name: Sfx): void;
  source(kind: 'sfx' | 'voice', name: Sfx | Voice): 'file' | 'synth' | 'loading';
  ready: Promise<void>;
}

const INSTRUMENTS: Record<Drum, [dur: number, variants: number, (k: Kit, v: number) => void]> = {
  odaiko: [2, 3, (k, v) => D.odaiko(k, { v })],
  nagado: [1.1, 3, (k, v) => D.nagado(k, { v })],
  ka: [0.2, 3, (k, v) => D.ka(k, { v })],
  shime: [0.3, 3, (k, v) => D.shime(k, { v })],
  kane: [0.9, 2, (k, v) => D.kane(k, { v })],
  chiki: [0.2, 2, (k, v) => D.kane(k, { v, damped: true })],
  hyoshigi: [0.3, 2, (k, v) => D.hyoshigi(k, { v })],
  moku: [0.25, 2, (k, v) => D.moku(k, { v })],
  bonsho: [9, 1, (k, v) => D.bonsho(k, { v })],
};

/** Runs jobs a few at a time so loading never freezes the menu. */
function pool(width: number) {
  const waiting: { p: number; run: () => Promise<void> }[] = [];
  let busy = 0;
  const next = () => {
    while (busy < width && waiting.length) {
      let best = 0;
      for (let i = 1; i < waiting.length; i++) if (waiting[i].p > waiting[best].p) best = i;
      const [job] = waiting.splice(best, 1);
      busy++;
      void job.run().catch((e) => console.warn('[audio]', e)).finally(() => {
        busy--;
        setTimeout(next, 0);
      });
    }
  };
  return (p: number, run: () => Promise<void>) => {
    const job = { p, run };
    waiting.push(job);
    next();
    return job;
  };
}

const decoder = () => new OfflineAudioContext(2, 1, RATE);

/** Recordings wait until the player has something to look at. The timer is for tabs opened in the background. */
const firstFrame = () =>
  new Promise<void>((done) => {
    requestAnimationFrame(() => requestAnimationFrame(() => done()));
    setTimeout(done, 1500);
  });

async function fetchAudio(file: string): Promise<AudioBuffer> {
  const r = await fetch(audioUrl(file), { priority: 'low' });
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return decoder().decodeAudioData(await r.arrayBuffer());
}

/** Loads what it can of a set. Throws only when nothing at all came through. */
async function fetchSet(files: string[], loop?: number, lead?: number): Promise<Sound[]> {
  const got = await Promise.allSettled(files.map(fetchAudio));
  const ok = got.flatMap((g) => (g.status === 'fulfilled' ? [prepare(g.value, loop, lead)] : []));
  for (const g of got) if (g.status === 'rejected') console.warn('[audio]', g.reason);
  if (!ok.length) throw new Error('no usable file');
  return ok;
}

export function createBank(manifest: Manifest): Bank {
  const sfx = new Map<Sfx, Sound[]>();
  const voices = new Map<Voice, Sound[]>();
  const tracks = new Map<string, AudioBuffer | null>();
  const origin = new Map<string, 'file' | 'synth'>();
  const jobs = new Map<Sfx, { p: number }[]>();
  let kit: Instruments | undefined;
  const synth = pool(3);
  const net = pool(3);
  const all: Promise<void>[] = [];
  const queue = (via: typeof synth, p: number, run: () => Promise<void>) => {
    let job!: { p: number };
    all.push(new Promise<void>((done) => { job = via(p, () => run().finally(done)); }));
    return job;
  };

  const synthSfx = async (name: Sfx, i: number) => {
    if (origin.get(`sfx/${name}`) === 'file') return;
    const r = RECIPES[name];
    const b = await render(r.dur, r.stereo ? 2 : 1, name.length * 131 + name.charCodeAt(0) * 7 + i * 977 + 1, r.play);
    // The recording may have landed meanwhile. The two never mix.
    if (origin.get(`sfx/${name}`) === 'file') return;
    const s = prepare(b, r.loop);
    (sfx.get(name) ?? sfx.set(name, []).get(name)!).push(s);
    origin.set(`sfx/${name}`, 'synth');
  };

  const shown = firstFrame();
  for (const name of Object.keys(RECIPES) as Sfx[]) {
    const e = manifest.sfx[name];
    const takes = RECIPES[name].n ?? 1;
    // First take of everything before second takes of anything.
    const stand = (i: number) => queue(synth, e.priority - i * 11, () => synthSfx(name, i));
    const rest = () => {
      for (let i = 1; i < takes; i++) stand(i);
    };
    const mine = [stand(0)];
    jobs.set(name, mine);
    if (!e.files.length) {
      rest();
      continue;
    }
    // One take is enough to stand in. The others are only worth rendering when the recording never comes.
    all.push(shown.then(() => {
      mine.push(queue(net, e.priority, async () => {
        const sustained = RECIPES[name].loop !== undefined;
        try {
          const set = await fetchSet(e.files, sustained ? (e.loop ?? 0) : undefined, e.lead);
          sfx.set(name, set);
          origin.set(`sfx/${name}`, 'file');
        } catch {
          rest();
        }
      }));
    }));
  }

  // The band is wanted early: the title theme starts on the first click, and phrases need it too.
  const band = new Promise<Instruments>((done) => {
    queue(synth, 20, async () => {
      const made = {} as Instruments;
      await Promise.all((Object.keys(INSTRUMENTS) as Drum[]).map(async (name) => {
        const [dur, n, play] = INSTRUMENTS[name];
        const layers = [0.45, 1].map((v, l) =>
          Promise.all(Array.from({ length: n }, async (_, i) => {
            const b = await render(dur, 1, 300 + i * 17 + l * 5 + name.length, (k) => play(k, v));
            return level(b);
          })),
        );
        const [soft, hard] = await Promise.all(layers);
        made[name] = { soft, hard };
      }));
      kit = made;
      done(made);
    });
  });

  for (const name of Object.keys(PHRASES) as Voice[]) {
    const e = manifest.voice[name];
    queue(synth, e.priority - 6, async () => {
      const inst = await band;
      if (origin.get(`voice/${name}`) === 'file') return;
      const p = PHRASES[name];
      const s = prepare(await render(p.dur, 2, 40 + name.length, (k) => p.play(k, inst)));
      if (origin.get(`voice/${name}`) === 'file') return;
      voices.set(name, [s]);
      origin.set(`voice/${name}`, 'synth');
    });
    if (!e.files.length) continue;
    // The title is the first thing anybody hears, then come the calls that start and end a round.
    const p = name === 'title' ? 20 : name === 'welcome' ? 19 : e.priority + 1;
    all.push(shown.then(() => void queue(net, p, async () => {
      const set = await fetchSet(e.files).catch(() => null);
      if (!set) return;
      voices.set(name, set);
      origin.set(`voice/${name}`, 'file');
    })));
  }

  const settle = async () => {
    // Falling back queues more work while we wait.
    for (let n = -1; n !== all.length; ) {
      n = all.length;
      await Promise.all(all);
    }
  };

  return {
    sfx: (n) => sfx.get(n),
    voice: (n) => voices.get(n),
    instruments: () => kit,
    track(file) {
      if (!tracks.has(file)) {
        tracks.set(file, null);
        net(8, async () => void tracks.set(file, await fetchAudio(file)));
      }
      return tracks.get(file) ?? undefined;
    },
    want(n) {
      for (const j of jobs.get(n) ?? []) j.p = 15;
    },
    source: (kind, n) => origin.get(`${kind}/${n}`) ?? 'loading',
    ready: settle(),
  };
}
