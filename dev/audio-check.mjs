// Behaviour of the live engine: node dev/audio-check.mjs   (run `node dev/audio-render.mjs sfx,voice,music` once before)
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const shots = path.join(root, '.shots/audio');
const vite = await createServer({ root, server: { port: 5205, strictPort: true, hmr: false }, logLevel: 'error' });
await vite.listen();
const browser = await chromium.launch();
const URL = 'http://localhost:5205/dev/audio.html';
let failed = 0;
const check = (ok, what, got = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${got === '' ? '' : `  (${got})`}`);
};
async function open(before) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.setDefaultNavigationTimeout(90000);
  page.errors = [];
  page.warnings = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => (m.type() === 'error' ? page.errors : m.type() === 'warning' ? page.warnings : []).push(m.text()));
  await before?.(page);
  await page.goto(URL);
  return page;
}
const ready = (page) => page.waitForFunction(() => window.lab?.ready, null, { timeout: 60000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const live = async () => {
  const page = await open();
  await ready(page);
  check(await page.evaluate(() => window.lab.insides.ctx === null), 'no AudioContext before a gesture');
  await page.evaluate(() => (window.lab.audio.music('title'), window.lab.audio.play('punch')));
  await page.mouse.click(5, 5);
  await page.evaluate(() => 0);
  await page.locator('#music button').first().click();
  await page.waitForFunction(() => window.lab.insides.engine?.parts.score.info.state === 'title');
  check(true, 'click unlocks and the title theme begins');
  const r = await page.evaluate(async () => {
    const { audio, insides } = window.lab;
    const sfx = insides.engine.parts.sfx;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const out = {};
    for (let i = 0; i < 50; i++) audio.play('dokyu');
    out.burst = sfx.voices;
    await wait(400);
    for (const n of ['punch', 'kick', 'slash', 'slash_hit', 'splat', 'break', 'jump', 'land', 'block', 'parry', 'clash', 'deflect', 'teppo', 'shuriken', 'explosion', 'thunder', 'gust']) for (let i = 0; i < 6; i++) audio.play(n, { delay: i * 0.09 });
    out.wall = sfx.voices;
    for (const bad of [NaN, Infinity, undefined, null]) audio.play('punch', { pan: bad, gain: bad, rate: bad, delay: bad === Infinity ? 0 : bad }), audio.loop('paint', 'bad', true, { pan: bad, gain: bad, rate: bad });
    await wait(4500); // the last thunder starts at 0.45 s and rings for 3 s, longer when pitched down
    out.after = sfx.voices;
    for (let i = 0; i < 6; i++) audio.loop('flame', 'f' + i, true, { gain: 0.5 + i * 0.01 });
    out.flames = sfx.voices;
    await wait(500);
    out.watchdog = sfx.voices;
    audio.slowmo(0.8);
    audio.play('death');
    await wait(50);
    audio.slowmo(0);
    audio.voice('round_2');
    audio.voice('mikiri');
    out.speaking = insides.engine.parts.announcer.speaking;
    audio.music('fight');
    const t = performance.now();
    while (insides.engine.parts.score.info.state !== 'fight' && performance.now() - t < 4000) await wait(20);
    out.toFight = Math.round(performance.now() - t);
    audio.music('clutch');
    audio.music('final');
    audio.music('fight');
    await wait(2600);
    out.changedMind = insides.engine.parts.score.info.state;
    audio.play('nonsense');
    audio.play('punch', { pan: 9, gain: NaN, rate: 0 });
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(200);
    out.hidden = insides.ctx.state;
    for (let i = 0; i < 20; i++) audio.play('gong'), audio.play('punch');
    out.whileHidden = sfx.voices;
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    const woke = performance.now();
    while (insides.ctx.state !== 'running' && performance.now() - woke < 3000) await wait(20);
    out.shown = insides.ctx.state;
    out.wokeIn = Math.round(performance.now() - woke);
    const cost = performance.now();
    for (let i = 0; i < 1000; i++) audio.play('punch'), audio.loop('flame', 'x', true), audio.slowmo(0);
    out.us = Math.round(performance.now() - cost);
    audio.music('silence');
    return out;
  });
  check(r.burst === 1, '50 crossbow bolts in one frame make one sound', r.burst);
  check(r.wall <= 30, 'a wall of noise stays under the voice cap', r.wall);
  check(r.after === 0, 'every voice is released afterwards', r.after);
  check(r.flames === 3, 'six flamethrowers share three voices', r.flames);
  check(r.watchdog === 0, 'forgotten loops stop by themselves', r.watchdog);
  check(r.speaking === 'round_2', 'announcer speaks', r.speaking);
  check(r.toFight < 2500, 'music reaches the fight on a boundary', `${r.toFight} ms`);
  check(r.changedMind === 'fight', 'changing its mind twice ends in the right place', r.changedMind);
  check(r.hidden === 'suspended' && r.shown === 'running', 'sleeps while hidden, wakes after', `${r.hidden}, ${r.shown} in ${r.wokeIn} ms`);
  check(r.whileHidden < 5, 'nothing piles up while hidden', r.whileHidden);
  check(r.us < 60, '3000 calls cost', `${r.us} ms`);
  check(page.errors.length === 0, 'no errors', page.errors.join('; '));
};

const recordings = async () => {
  const wav = (n) => fs.readFileSync(path.join(shots, n));
  const page = await open(async (p) => {
    await p.route('**/audio/manifest.json', (r) => r.fulfill({ json: {
      sfx: {
        punch: { files: ['sfx/a.wav', 'sfx/b.wav'], gain: 0.8, voices: 4 },
        flame: { files: ['sfx/flame.wav'] },
        kick: { files: ['sfx/missing.wav'] },
        slash: { files: ['sfx/garbage.wav', 'sfx/a.wav'] },
      },
      voice: { hajime: { files: ['voice/h.wav'] } },
      music: { fight: { files: ['music/fight.wav'], bpm: 148, beats: 4 } },
    } }));
    const files = { 'sfx/a.wav': 'sfx-kick.wav', 'sfx/b.wav': 'sfx-punch.wav', 'sfx/flame.wav': 'sfx-flame.wav', 'voice/h.wav': 'voice-hajime.wav', 'music/fight.wav': 'music-lobby.wav' };
    await p.route(/:\d+\/audio\/(sfx|voice|music)\//, (r) => {
      const f = files[r.request().url().split('/audio/')[1]];
      if (f) return r.fulfill({ body: wav(f), contentType: 'audio/wav' });
      return r.request().url().includes('garbage') ? r.fulfill({ body: 'not audio at all' }) : r.fulfill({ status: 404 });
    });
  });
  await ready(page);
  await page.mouse.click(5, 5);
  const s = await page.evaluate(() => {
    const b = window.lab.insides.bank;
    const f = b.sfx('flame')[0];
    return { punch: b.source('sfx', 'punch'), takes: b.sfx('punch').length, flame: b.source('sfx', 'flame'), loop: f.loopStart > 0 && f.loopEnd > f.loopStart, kick: b.source('sfx', 'kick'), slash: b.source('sfx', 'slash') + b.sfx('slash').length, hajime: b.source('voice', 'hajime'), other: b.source('sfx', 'block') };
  });
  check(s.punch === 'file' && s.takes === 2, 'files listed in the manifest replace the synth', `punch: ${s.punch} x${s.takes}`);
  check(s.flame === 'file' && s.loop, 'a recorded sustained sound is made to loop');
  check(s.kick === 'synth', 'a missing file falls back to the synth', s.kick);
  check(s.slash === 'file1', 'one broken file out of two is skipped', s.slash);
  check(s.hajime === 'file' && s.other === 'synth', 'voice too, everything else untouched');
  await page.locator('#music button', { hasText: 'fight' }).click();
  await page.waitForFunction(() => window.lab.insides.engine?.parts.score.info.state === 'fight');
  await page.waitForFunction(() => window.lab.insides.engine.parts.score.info.recorded, null, { timeout: 8000 }).catch(() => {});
  const track = await page.evaluate(() => {
    const i = window.lab.insides;
    return { loaded: !!i.bank.track('music/fight.wav'), state: i.engine.parts.score.info };
  });
  check(track.loaded && track.state.recorded, 'a recorded loop takes over from the generated piece', JSON.stringify(track.state));
  check(page.errors.filter((e) => !e.includes('404')).length === 0, 'no errors', page.errors.join('; '));
};

/** A slow line must never mean a silent game. */
const waiting = async () => {
  const wav = fs.readFileSync(path.join(shots, 'sfx-kick.wav'));
  let release;
  const gate = new Promise((go) => (release = go));
  const asked = [];
  const page = await open(async (p) => {
    await p.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window);
      let frames = 0;
      raf(function count() { window.frames_ = ++frames; if (frames < 9) raf(count); });
      const get = window.fetch.bind(window);
      window.fetch = (u, o) => (String(u).includes('/audio/sfx/') && (window.firstAsk ??= frames), get(u, o));
    });
    await p.route('**/audio/manifest.json', (r) => r.fulfill({ json: {
      sfx: { punch: { files: ['sfx/a.wav', 'sfx/b.wav'], priority: 6 }, flame: { files: ['sfx/f.wav'], priority: 5 }, death: { files: ['sfx/d.wav'], priority: 10 } },
      voice: { hajime: { files: ['voice/h.wav'] } },
    } }));
    await p.route(/:\d+\/audio\/(sfx|voice)\//, async (r) => {
      asked.push(r.request().url().split('/audio/')[1]);
      await gate;
      await r.fulfill({ body: wav, contentType: 'audio/wav' });
    });
  });
  const source = () => page.evaluate(() => {
    const b = window.lab.insides.bank;
    return ['punch', 'flame', 'death'].map((n) => `${b.source('sfx', n)}${b.sfx(n)?.length ?? 0}`).join() + ',' + b.source('voice', 'hajime');
  });
  await page.waitForFunction(() => {
    const b = window.lab?.insides.bank;
    return b && ['punch', 'flame', 'death'].every((n) => b.source('sfx', n) === 'synth') && b.source('voice', 'hajime') === 'synth';
  }, null, { timeout: 15000 });
  check((await source()) === 'synth1,synth1,synth1,synth', 'the synth stands in while recordings are on their way', await source());
  check((await page.evaluate(() => window.firstAsk)) >= 1, 'nothing is downloaded before the first frame', `asked after frame ${await page.evaluate(() => window.firstAsk)}`);
  check(asked[0] === 'sfx/d.wav', 'the most important sound is fetched first', asked.join(' '));
  await page.mouse.click(5, 5);
  const during = await page.evaluate(async () => {
    const { audio, insides } = window.lab;
    await audio.unlock();
    audio.play('punch');
    audio.loop('flame', 'x', true);
    return insides.engine.parts.sfx.voices;
  });
  check(during === 2, 'and it can be heard meanwhile', during);
  release();
  await ready(page);
  check((await source()) === 'file2,file1,file1,file', 'each recording takes over when it lands, without synth takes mixed in', await source());
  check(page.errors.length === 0, 'no errors', page.errors.join('; '));
};

const broken = async () => {
  for (const [what, before] of [
    ['no Web Audio at all', (p) => p.addInitScript(() => { delete window.AudioContext; delete window.OfflineAudioContext; delete window.webkitAudioContext; })],
    ['AudioContext throws', (p) => p.addInitScript(() => { window.AudioContext = class { constructor() { throw new Error('no device'); } }; })],
    ['manifest missing', (p) => p.route('**/audio/manifest.json', (r) => r.fulfill({ status: 404 }))],
    ['manifest is not JSON', (p) => p.route('**/audio/manifest.json', (r) => r.fulfill({ body: '<html>' }))],
  ]) {
    const page = await open(before);
    await page.waitForFunction(() => window.lab);
    if (what.startsWith('manifest')) await ready(page);
    const e = await page.evaluate(async () => {
      const a = window.lab.audio;
      try {
        await a.unlock();
        a.play('punch'); a.loop('flame', 'x', true); a.loop('flame', 'x', false); a.voice('hajime'); a.music('fight'); a.slowmo(0.5); a.volumes({ master: 1, music: 1, sfx: 1, voice: 1 });
        return '';
      } catch (e) { return String(e); }
    });
    await sleep(200);
    const errors = page.errors.filter((x) => !x.includes('404'));
    check(!e && !errors.length, `${what}: silent, no errors`, e || errors.join('; '));
    if (what.startsWith('manifest')) check(await page.evaluate(() => window.lab.insides.bank.source('sfx', 'punch') === 'synth'), `${what}: synth still plays`);
  }
};

// node dev/audio-check.mjs [live,recordings,waiting,broken]: all of them, or only the groups named.
const groups = { live, recordings, waiting, broken };
const wanted = process.argv[2]?.split(',') ?? Object.keys(groups);
await Promise.all(wanted.map((g) => groups[g]().catch((e) => check(false, e.message.split('\n')[0]))));
console.log(failed ? `${failed} failed` : 'all good');
await browser.close();
await vite.close();
process.exit(failed ? 1 : 0);
