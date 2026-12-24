// node dev/ink-shot.mjs out.png "scene=strokes&t=1" [dpr=1] [w=1600] [h=900] [clip=x,y,w,h]
// Several shots: separate jobs with "--".
import { chromium } from 'playwright';
const jobs = [[]];
for (const a of process.argv.slice(2)) a === '--' ? jobs.push([]) : jobs.at(-1).push(a);
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
for (const [out, query, ...rest] of jobs) {
  const o = Object.fromEntries(rest.map((r) => r.split('=')));
  const page = await browser.newPage({ viewport: { width: +(o.w ?? 1600), height: +(o.h ?? 900) }, deviceScaleFactor: +(o.dpr ?? 1) });
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text()));
  page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 1500)));
  await page.goto(`http://localhost:5201/dev/ink.html?${query}`);
  await page.waitForFunction(() => window.__scene, null, { timeout: 15000 }).catch(() => console.log('no scene'));
  await page.evaluate(() => window.__scene?.ready);
  const clip = o.clip?.split(',').map(Number);
  await page.screenshot({ path: `.shots/ink/${out}`, ...(clip ? { clip: { x: clip[0], y: clip[1], width: clip[2], height: clip[3] } } : {}) });
  await page.close();
}
await browser.close();
