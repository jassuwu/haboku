/** Behaviour of the UI that a screenshot cannot show. Needs vite on 5204.
 *  node dev/ui-check.mjs [test,test] [WxH,WxH]   both optional; sizes only narrow the layout test */
import { chromium } from 'playwright';

const URL = 'http://localhost:5204/dev/ui.html';
const Btn = { Left: 1, Right: 2, Jump: 4, Down: 8, Attack: 16, Block: 32, Throw: 64 };
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failed = 0;
const is = (what, got, want) => {
  const ok = typeof want === 'function' ? want(got) : JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `  got ${JSON.stringify(got)}`}`);
};
async function open(state, o = {}, path = '') {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['clipboard-read', 'clipboard-write'], ...o });
  const p = await ctx.newPage();
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => is(`${state}: no page error`, e.message, ''));
  await p.goto(`${URL}?s=${state}${path}`);
  await p.waitForFunction((s) => document.title === `UI: ${s}`, state, { timeout: 8000 });
  await p.waitForTimeout(250);
  return p;
}
const calls = (p, k) => p.evaluate((k) => (window.calls ?? []).filter((c) => c[0] === k), k);
const focus = (p) => p.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent || document.activeElement?.tagName);
const phone = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };

const tests = {
  async keyboard() {
    const p = await open('title');
    is('title: Enter plays with friends at once', (await p.keyboard.press('Enter'), (await calls(p, 'create')).length), 1);
    await p.keyboard.press('ArrowRight');
    is('title: right from Play reaches the code', await focus(p), (s) => /code|Join/i.test(s));
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('ArrowRight');
    is('title: arrows go on to Quick match or Practice', await focus(p), (s) => /Quick|Practice/.test(s));
    is('title: focus is drawn', await p.evaluate(() => document.querySelector('#ui').classList.contains('keys')), true);
    is('title: owns the keyboard', await p.evaluate(() => ui.capturing), true);
  },
  async paste() {
    const p = await open('title');
    await p.evaluate(() => navigator.clipboard.writeText('come on https://haboku.example/r/qmjd now'));
    await p.focus('#ui-code');
    await p.keyboard.press('ControlOrMeta+v');
    await p.keyboard.press('Enter');
    is('join: a pasted link becomes the code', (await calls(p, 'join'))[0]?.[2], 'QMJD');
    await p.fill('#ui-code', 'k 1z');
    await p.keyboard.press('Enter');
    is('join: half a code is refused', (await calls(p, 'join')).length, 1);
  },
  async profile() {
    const p = await open('title');
    await p.fill('#ui-name', '  Mika   the\u202e Very Long Name ');
    await p.locator('.sign-seal').click();
    await p.locator('.seal-cell').nth(4).click();
    await p.reload();
    await p.waitForTimeout(500);
    is('profile: cleaned, shortened and remembered', await p.evaluate(() => [ui.profile.name, ui.profile.seal]), (v) => v[0].startsWith('Mika the') && [...v[0]].length <= 14 && v[1] === 4);
  },
  async invite() {
    const p = await open('invite');
    await p.evaluate(() => history.replaceState(null, '', '/'));
    await p.evaluate(() => ui.show('title'));
    await p.keyboard.press('Enter');
    is('invite: one press joins, even after the app cleans the address', (await calls(p, 'join'))[0]?.[2], 'KZRT');
    await p.evaluate(() => (ui.show('playing'), ui.show('title')));
    is('invite: used up once you have been in the room', await p.evaluate(() => document.querySelector('.title').dataset.view), 'menu');
  },
  async letter() {
    const words = (p) => p.evaluate(() => [document.querySelector('.challenge').textContent, document.querySelector('.room-note').textContent]);
    const p = await open('invite');
    is('letter: signed by the host', await words(p), ['Aki has challenged you', 'Room KZRT, 2 of 6 are in']);
    const silent = await open('invite-silent');
    is('letter: no answer is still an invitation', await words(silent), ['You have been challenged', 'Room KZRT']);
    const gone = await open('invite-gone');
    is('letter: a closed room offers another', await gone.evaluate(() => document.activeElement.textContent), (s) => s.includes('Open a room'));
    await gone.locator('.word', { hasText: 'Try it anyway' }).click();
    is('letter: and still lets you try', (await calls(gone, 'join'))[0]?.[2], 'KZRT');
    const full = await open('invite-full');
    await full.keyboard.press('Enter');
    is('letter: a full room does not lock the button', (await calls(full, 'join'))[0]?.[2], 'KZRT');
    await full.evaluate(() => (window.news = { host: '<b>x</b>', players: 1, max: 6, playing: false }));
    await full.waitForFunction(() => document.querySelector('.challenge').textContent.startsWith('<b>x</b> has'), null, { timeout: 8000 });
    is('letter: asks again by itself', (await words(full))[1], 'Room KZRT');
  },
  async holding() {
    const p = await open('fight-hold');
    const pick = (weapon, frames) => p.evaluate(([weapon, frames]) => {
      const w = { phase: 2, target: 5, players: [0, 1, 2, 3, 4, 5].map((slot) => ({ slot, active: 1, alive: 1, weapon: 0, ammo: 5, wins: 2 })) };
      const s = { rtt: 40, jitter: 3, lead: 6, error: 0 };
      ui.hud(w, 0, s);
      w.players[0].weapon = weapon;
      for (let i = 0; i < frames; i++) ui.hud(w, 0, s);
      const e = document.querySelector('.hold-hint');
      return e.hidden ? '' : e.textContent;
    }, [weapon, frames]);
    is('hold: said for the first two of each', [await pick(10, 60), await pick(10, 60), await pick(10, 60)], ['hold to charge', 'hold to charge', '']);
    is('hold: each weapon has its own words', [await pick(9, 60), await pick(5, 60), await pick(12, 60), await pick(1, 60)], ['hold to spray', 'hold to spray', 'hold to paint', '']);
    is('hold: one lost at once does not count', [await pick(9, 5), await pick(9, 60), await pick(9, 60)], ['hold to spray', 'hold to spray', '']);
    is('hold: remembered', await p.evaluate(() => JSON.parse(localStorage['haboku.held'])[10]), 2);
  },
  async wall() {
    for (const [state, o] of [['results-four', {}], ['results', {}], ['results-many', {}], ['results-four', phone], ['results-many', phone]]) {
      const p = await open(state, o);
      const at = `${state} ${o.hasTouch ? 'phone' : '1280'}`;
      const view = () => p.evaluate(() => {
        const sheet = document.querySelector('.peerless').getBoundingClientRect().left - 33;
        const all = [...document.querySelectorAll('.scroll')].map((e) => [...e.querySelectorAll('button')].every((b) => b.getBoundingClientRect().right <= sheet + 1 && b.getBoundingClientRect().left >= 0));
        return { n: all.length, clear: all.filter(Boolean).length, last: all.at(-1), marks: [...document.querySelectorAll('.round')].filter((e) => e.offsetParent).length };
      });
      const v = await view();
      is(`wall: ${at}: all in view, or an index of all`, v, (v) => v.clear === v.n || v.marks === v.n);
      if (!v.marks) continue;
      await p.locator('.round').last().click();
      // A long wall takes the browser a while to glide along: wait until it stands still.
      await p.evaluate(() => new Promise((ok) => {
        const w = document.querySelector('.wall');
        let x = -1;
        const t = setInterval(() => (w.scrollLeft === x ? (clearInterval(t), ok()) : (x = w.scrollLeft)), 150);
      }));
      is(`wall: ${at}: the last one comes clear of the sheet`, (await view()).last, true);
    }
    const p = await open('results');
    await p.locator('.word', { hasText: 'Share' }).nth(2).click();
    is('wall: Share names the painting', (await calls(p, 'sharePainting'))[0]?.[1], 2);
  },
  async lobbyKeys() {
    const p = await open('lobby-host');
    is('lobby: the fighter has the keys', await p.evaluate(() => ui.capturing), false);
    await p.locator('.opt', { hasText: '7' }).click();
    is('lobby: a clicked button gives the keys back', await p.evaluate(() => [document.activeElement === document.body, ui.capturing]), [true, false]);
    is('lobby: rounds to win', (await calls(p, 'settings'))[0]?.[1], { target: 7 });
    await p.keyboard.press('Tab');
    is('lobby: Tab steps onto the strip', await p.evaluate(() => ui.capturing), true);
    await p.keyboard.press('Escape');
    is('lobby: Esc steps off', await p.evaluate(() => ui.capturing), false);
    await p.locator('.room-code').click();
    is('lobby: clicking the code copies it', await p.evaluate(() => navigator.clipboard.readText()), 'KZRT');
    await p.locator('.word', { hasText: 'Send the link' }).click();
    await p.waitForTimeout(100);
    is('lobby: the link is shareable', await p.evaluate(() => navigator.clipboard.readText()), (s) => s.endsWith('/r/KZRT'));
    await p.keyboard.press('Enter');
    is('lobby: Enter starts for the host', (await calls(p, 'start')).length, 1);
  },
  async panel() {
    const p = await open('fight');
    await p.keyboard.press('Escape');
    is('fight: Esc opens the menu', await p.evaluate(() => [document.querySelector('.panel').classList.contains('on'), ui.capturing]), [true, true]);
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    is('menu: arrows and Enter reach Settings', await p.evaluate(() => document.querySelector('.panel h2').textContent), 'Settings');
    await p.keyboard.press('ArrowLeft');
    is('settings: arrows move a slider', (await calls(p, 'audioSettings')).at(-1)?.[1]?.master, 0.75);
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    is('menu: Esc twice is back in the fight', await p.evaluate(() => [document.querySelector('.panel').classList.contains('on'), ui.capturing]), [false, false]);
  },
  async gamepad() {
    const p = await open('title');
    await p.evaluate(() => {
      window.pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      navigator.getGamepads = () => [window.pad];
      dispatchEvent(new Event('gamepadconnected'));
    });
    const tap = async (i) => {
      await p.evaluate((i) => (pad.buttons[i].pressed = true), i);
      await p.waitForTimeout(70);
      await p.evaluate((i) => (pad.buttons[i].pressed = false), i);
      await p.waitForTimeout(70);
    };
    for (let i = 0; i < 4 && !/Practice/.test(await focus(p)); i++) await tap(15);
    await tap(0);
    is('pad: d-pad and A open Practice', await p.evaluate(() => document.querySelector('.title').dataset.view), 'practice');
    await tap(0);
    is('pad: A starts it', (await calls(p, 'practice')).length, 1);
    await tap(1);
    is('pad: B goes back', await p.evaluate(() => document.querySelector('.title').dataset.view), 'menu');
  },
  async touch() {
    const p = await open('fight', phone);
    const cdp = await p.context().newCDPSession(p);
    const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([id, x, y]) => ({ id, x, y })) });
    const read = () => p.evaluate(() => ({ ...ui.touch() }));
    is('touch: controls are out', await read(), { buttons: 0, aim: null });
    is('touch: the camera is told to stay clear', await p.evaluate(() => ({ ...ui.insets })), (i) => i.left > 60 && i.right > 100 && i.right < 170 && !i.top && !i.bottom);
    await send('touchStart', [[1, 150, 280]]);
    await send('touchMove', [[1, 195, 282]]);
    is('touch: left thumb runs', (await read()).buttons, Btn.Right);
    await send('touchStart', [[1, 195, 282], [2, 760, 300]]);
    await send('touchMove', [[1, 195, 282], [2, 740, 300]]);
    is('touch: a short drag only aims', await read(), (v) => v.buttons === Btn.Right && Math.abs(Math.abs(v.aim) - Math.PI) < 0.01);
    await send('touchMove', [[1, 195, 282], [2, 710, 300]]);
    is('touch: a long one attacks while running', (await read()).buttons, Btn.Right | Btn.Attack);
    await send('touchMove', [[1, 180, 225], [2, 710, 300]]);
    is('touch: push up to jump', (await read()).buttons & Btn.Jump, Btn.Jump);
    await send('touchEnd', []);
    is('touch: letting go lets go', await read(), { buttons: 0, aim: null });
    const g = await p.locator('.pad-guard').boundingBox();
    await send('touchStart', [[3, g.x + 26, g.y + 26]]);
    is('touch: guard', (await read()).buttons, Btn.Block);
    await send('touchEnd', []);
    is('touch: nothing overlaps the thumbs', await p.evaluate(() => {
      const r = [...document.querySelectorAll('.pad')].map((e) => e.getBoundingClientRect());
      const s = document.querySelector('.stick-aim .ring').getBoundingClientRect();
      const hit = (a, b) => Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) < (a.width + b.width) / 2 - 6;
      return r.some((a, i) => hit(a, s) || r.some((b, j) => j > i && hit(a, b)));
    }), false);
    await p.locator('.mood-open').tap();
    await p.locator('.mood-pick').nth(1).tap();
    is('touch: emote', (await calls(p, 'emote'))[0]?.[1], 1);
  },
  async cost() {
    const p = await open('fight');
    const r = await p.evaluate(() => {
      const player = (slot) => ({ slot, active: 1, alive: 1, weapon: 1, ammo: 6, wins: 2 });
      const w = { phase: 2, target: 5, players: [0, 1, 2, 3, 4, 5].map(player) };
      const s = { rtt: 40, jitter: 3, lead: 6, error: 0 };
      ui.hud(w, 0, s);
      let writes = 0;
      const m = new MutationObserver((l) => (writes += l.length));
      m.observe(document.querySelector('.hud'), { subtree: true, childList: true, attributes: true, characterData: true });
      const t = performance.now();
      for (let i = 0; i < 20000; i++) ui.hud(w, 0, s);
      const us = ((performance.now() - t) / 20000) * 1000;
      writes += m.takeRecords().length;
      return { us, writes };
    });
    is(`hud: ${r.us.toFixed(2)} µs a frame, no writes when nothing changed`, r, (v) => v.us < 20 && v.writes === 0);
  },
  async motion() {
    const p = await open('title', { reducedMotion: 'reduce' });
    is('reduced motion: calm flashes and less shake by default', await p.evaluate(() => [ui.options.calmFlashes, ui.options.shake]), [true, 0.3]);
  },
  async layout() {
    const SIZES = [[1440, 900], [1280, 720], [2560, 1440], [1366, 625], [1024, 560], [1024, 768], [768, 1024], [844, 390], [667, 375], [932, 430], [390, 844], [360, 640]].filter((z) => !process.argv[3] || process.argv[3].split(',').includes(z.join('x')));
    const outside = (p, root) => p.evaluate((root) => [...document.querySelectorAll(`${root} :is(button, input, h1, p, b)`)].filter((e) => e.offsetParent && !e.closest('[inert]')).filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width && (e.textContent || e.id) && (r.left < -1 || r.right > innerWidth - 4 || r.top < -1 || r.bottom > innerHeight + 1);
    }).map((e) => (e.textContent || e.id).trim()), root);
    // Which paper, which state, which part of the page has to fit.
    const views = [['title', '.title'], ['seals', '.title'], ['practice', '.title'], ['invite-long', '.title'], ['invite-gone', '.title'], ['error-code', '.title'], ['lobby-host', '.lobby'], ['lobby-count', '.lobby'], ['fight', '.hud'], ['fight-hold', '.hud'], ['results', '.after'], ['results-many', '.after'], ['menu', '.panel']];
    const jobs = SIZES.flatMap(([w, h]) => views.map(([s, root]) => ({ w, h, s, root })));
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let j; (j = jobs.shift()); ) {
        const small = Math.min(j.w, j.h) < 500;
        const p = await open(j.s, { viewport: { width: j.w, height: j.h }, hasTouch: small, isMobile: small });
        await p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => 0))));
        is(`layout: ${j.s} fits ${j.w}x${j.h}`, await outside(p, j.root), []);
        await p.context().close();
      }
    }));
  },
};
const only = process.argv[2]?.split(',');
await Promise.all(Object.entries(tests).filter(([k]) => !only || only.includes(k)).map(([k, t]) => t().catch((e) => is(`${k} finished`, e.message.split('\n')[0], ''))));
await browser.close();
console.log(failed ? `${failed} failed` : 'all good');
process.exitCode = failed ? 1 : 0;
