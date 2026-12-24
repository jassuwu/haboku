/**
 * Photograph the UI states. Needs vite on 5204.
 *   node dev/ui-shots.mjs                 every state at every size
 *   node dev/ui-shots.mjs lobby,fight d,p some states, some sizes (d 1440, h 1280, p phone, t portrait)
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const SIZES = {
  d: { viewport: { width: 1440, height: 900 } },
  h: { viewport: { width: 1280, height: 720 } },
  p: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  t: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
};
const ALL = ['title', 'title-join', 'seals', 'practice', 'invite', 'invite-long', 'invite-full', 'invite-gone', 'invite-silent', 'wait', 'error', 'error-code', 'settings-title', 'controls', 'credits', 'lobby', 'lobby-host', 'lobby-guest', 'lobby-ready', 'lobby-count', 'lobby-count-host', 'lobby-practice', 'fight', 'fight-hold', 'fight-ten', 'fight-dry', 'fight-slow', 'fight-lost', 'menu', 'emote-toast', 'results', 'results-few', 'results-four', 'results-five', 'results-many', 'results-look'];
const states = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2].split(',') : ALL;
const sizes = (process.argv[3] ?? 'd,h,p').split(',');
mkdirSync('.shots/ui', { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const jobs = sizes.flatMap((z) => states.map((s) => [z, s]));
const ctxs = Object.fromEntries(await Promise.all(sizes.map(async (z) => [z, await browser.newContext(SIZES[z])])));
async function shoot(z, s) {
  const page = await ctxs[z].newPage();
  page.on('pageerror', (e) => console.log(`${s} ${z}:`, e.stack.split('\n').slice(0, 6).join('\n')));
  page.on('console', (m) => m.type() === 'error' && console.log(`${s} ${z}:`, m.text()));
  try {
    await page.goto(`http://localhost:5204/dev/ui.html?s=${s}`, { timeout: 10000 });
    await page.waitForFunction((t) => document.title === `UI: ${t}`, s, { timeout: 6000 });
    await page.waitForTimeout(s.startsWith('results') ? 1900 : 650);
    await page.screenshot({ path: `.shots/ui/${s}-${z}.png` });
  } catch (e) {
    console.log(`${s} ${z}: FAILED`, e.message.split('\n')[0]);
    process.exitCode = 1;
  }
  await page.close();
}
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let j; (j = jobs.shift()); ) await shoot(...j);
}));
await browser.close();
