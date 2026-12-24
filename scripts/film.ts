/**
 * Films bot fights one frame at a time, so the film is smooth however slow the machine is.
 *   bunx vite --port 5291 &
 *   bun scripts/film.ts <outdir> seed:bots:from:seconds ...
 * The page's clock and dice are ours: the same numbers give the same fight. FPS=20 SIZE=1280x720.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:5291';
const FPS = Number(process.env.FPS ?? 20);
const [W, H] = (process.env.SIZE ?? '1280x720').split('x').map(Number) as [number, number];
const [out, ...takes] = process.argv.slice(2);
if (!out || !takes.length) {
  console.log('bun scripts/film.ts <outdir> seed:bots:from:seconds ...');
  process.exit(1);
}

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
await Promise.all(
  takes.map(async (take) => {
    const [seed, bots, from, seconds] = take.split(':').map(Number) as [number, number, number, number];
    const dir = `${out}/${seed}`;
    mkdirSync(dir, { recursive: true });
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    page.on('pageerror', (e) => console.log('[page error]', e.stack ?? e.message));
    await page.addInitScript((s: number) => {
      let now = 1000;
      let dice = s >>> 0;
      let queue: FrameRequestCallback[] = [];
      performance.now = () => now;
      Math.random = () => {
        dice = (dice + 0x6d2b79f5) >>> 0;
        let t = Math.imul(dice ^ (dice >>> 15), 1 | dice);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      window.requestAnimationFrame = (f) => queue.push(f);
      (window as any).roll = (ms: number, n = 1) => {
        while (n-- > 0) {
          now += ms;
          const due = queue;
          queue = [];
          for (const f of due) f(now);
        }
      };
    }, seed);
    await page.goto(BASE);
    await page.waitForFunction(() => (window as any).haboku, undefined, { polling: 100 });
    // The player is a bot as well: same body, borrowed brain.
    await page.evaluate(async ([s, n]) => {
      const game = (window as any).haboku;
      const { makeBot } = await import('/src/shared/bot/index.ts' as string);
      game.actions.practice({ name: 'Aki', seal: 0 }, n, 2, 5);
      const { session } = game;
      const set = session.setInput.bind(session);
      const brain = makeBot(session.slot, 2, s);
      session.setInput = () => {
        const i = brain.think(session.view);
        set(i.buttons, i.aim);
      };
    }, [seed, bots] as const);
    for (let left = Math.round(from * 60); left > 0; left -= 60) await page.evaluate((n) => (window as any).roll(1000 / 60, n), Math.min(left, 60));
    for (let i = 0; i < seconds * FPS; i++) {
      await page.evaluate((n) => (window as any).roll(1000 / 60, n), Math.round(60 / FPS));
      await page.screenshot({ path: `${dir}/${String(i).padStart(4, '0')}.png` });
    }
    console.log(dir, seconds * FPS, 'frames');
  }),
);
await browser.close();
