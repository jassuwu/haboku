// node dev/levels.shot.mjs name "?view=kanji&c=永" [w] [h] [waitMs]   (several triples may be chained with --)
import { chromium } from 'playwright';
const groups = process.argv.slice(2).join('\u0001').split('\u0001--\u0001').map((g) => g.split('\u0001'));
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
await Promise.all(groups.map(async ([name, query, w = 1600, h = 1000, wait = 500]) => {
  const p = await b.newPage({ viewport: { width: Number(w), height: Number(h) } });
  p.on('pageerror', (e) => console.log(name, 'pageerror', e.message));
  p.on('console', (m) => m.type() === 'error' && console.log(name, m.text()));
  await p.goto(`http://localhost:5207/dev/levels.html${query}`);
  await p.waitForTimeout(Number(wait));
  await p.screenshot({ path: `.shots/levels/${name}.png`, fullPage: h === '0' });
}));
await b.close();
