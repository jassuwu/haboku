// Filmstrips of live scenes: node dev/fighter.film.mjs "name|query|from,every,count|cols|w,h" ...  Scenes run three at a time.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
const jobs = process.argv.slice(2).map((a) => a.split('|'));
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
async function worker() {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const [name, query, times, cols = '4', size = '600,360'] = j;
    const [from, every, count] = times.split(',').map(Number);
    const [width, height] = size.split(',').map(Number);
    const p = await b.newPage({ viewport: { width, height } });
    p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log(name, m.type(), m.text()));
    p.on('pageerror', (e) => console.log(name, 'pageerror', e.message, e.stack?.split('\n').slice(0, 4).join('\n')));
    await p.goto(`http://localhost:5202/dev/fighter.html?live=${query}`);
    await p.waitForFunction(() => window.__ready === true, null, { timeout: 20000 }).catch(() => console.log('timeout', name));
    const dir = `.shots/fighter/film-${name}`;
    mkdirSync(dir, { recursive: true });
    const files = [];
    for (let i = 0; i < count; i++) {
      await p.evaluate((n) => window.__goto(n), from + i * every);
      const f = `${dir}/${String(i).padStart(3, '0')}.png`;
      await p.screenshot({ path: f });
      files.push(f);
    }
    await p.close();
    execFileSync('magick', ['montage', ...files, '-tile', `${cols}x`, '-geometry', '+3+3', '-background', '#555', `.shots/fighter/film-${name}.png`]);
    rmSync(dir, { recursive: true });
  }
}
await Promise.all([worker(), worker(), worker()]);
await b.close();
