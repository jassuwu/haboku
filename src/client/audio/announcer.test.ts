import { beforeEach, describe, expect, it } from 'vitest';
import type { Voice } from './api.ts';
import { createAnnouncer } from './announcer.ts';
import type { Bank } from './bank.ts';
import type { Sound } from './loudness.ts';
import { complete } from './manifest.ts';
import type { Mixer } from './mixer.ts';

/** Every line lasts one second. */
const LINE = { buffer: {}, gain: 1, at: 0, end: 1 } as unknown as Sound;
const manifest = complete({
  voice: {
    hajime: { priority: 9, stale: 0.5, cuts: true },
    round_1: { priority: 5, stale: 1.6 },
    mikiri: { priority: 3, stale: 0.45 },
    victory: { priority: 7, stale: 5 },
  },
});

let now = 0;
let started: { at: number; stopped: boolean }[] = [];
const param = () => ({ value: 1, setTargetAtTime() {} });
const node = () => ({ connect: (n: unknown) => n, gain: param() });
const ctx = {
  get currentTime() {
    return now;
  },
  createGain: node,
  createBufferSource() {
    const s = { at: 0, stopped: false };
    return { connect: (n: unknown) => n, start: (t: number) => started.push(Object.assign(s, { at: t })), stop: () => (s.stopped = true) };
  },
} as unknown as BaseAudioContext;
const mix = { voice: {}, room: {}, duckForVoice() {} } as unknown as Mixer;
let missing: Voice | null = null;
const bank = { voice: (n: Voice) => (n === missing ? undefined : [LINE]), source: (_: string, n: Voice) => (n === missing ? 'loading' : 'file') } as unknown as Bank;

const until = (a: ReturnType<typeof createAnnouncer>, t: number) => {
  while (now < t) {
    now += 0.025;
    a.pump();
  }
};

describe('announcer', () => {
  beforeEach(() => {
    now = 0;
    started = [];
    missing = null;
  });
  const make = () => createAnnouncer(ctx, mix, bank, manifest, () => now);

  it('never talks over itself', () => {
    const a = make();
    a.say('round_1');
    a.say('victory');
    expect(a.speaking).toBe('round_1');
    until(a, 3);
    expect(started).toHaveLength(2);
    expect(started[1].at).toBeGreaterThanOrEqual(1);
    expect(started.some((s) => s.stopped)).toBe(false);
  });

  it('drops lines that waited too long', () => {
    const a = make();
    a.say('round_1');
    a.say('mikiri');
    until(a, 3);
    expect(started).toHaveLength(1);
  });

  it('lets hajime cut the round number short', () => {
    const a = make();
    a.say('round_1');
    until(a, 0.6);
    a.say('hajime');
    expect(a.speaking).toBe('hajime');
    expect(started[0].stopped).toBe(true);
  });

  it('says the important thing first and each thing once', () => {
    const a = make();
    a.say('round_1');
    until(a, 0.8);
    a.say('mikiri');
    a.say('victory');
    a.say('victory');
    until(a, 1.2);
    expect(a.speaking).toBe('victory');
    until(a, 5);
    expect(started).toHaveLength(2);
  });

  it('waits for a line that is still loading, but not forever', () => {
    const a = make();
    missing = 'victory';
    a.say('victory');
    until(a, 1);
    expect(started).toHaveLength(0);
    missing = null;
    until(a, 1.1);
    expect(started).toHaveLength(1);
    missing = 'hajime';
    until(a, 3);
    a.say('hajime');
    until(a, 4);
    missing = null;
    until(a, 5);
    expect(started).toHaveLength(1);
  });
});
