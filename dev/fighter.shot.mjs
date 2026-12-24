// node dev/fighter.shot.mjs name "query" [name query ...]   (needs vite on 5202). Pages render three at a time.
import { chromium } from 'playwright';
const args = process.argv.slice(2);
const W = Number(process.env.VW ?? 1500), H = Number(process.env.VH ?? 700);
const jobs = [];
for (let i = 0; i < args.length; i += 2) jobs.push([args[i], args[i + 1]]);
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
async function worker() {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const [name, query] = j;
    const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: Number(process.env.DPR ?? 1) });
    p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log(name, m.type(), m.text()));
    p.on('pageerror', (e) => console.log(name, 'pageerror', e.message, e.stack?.split('\n').slice(0, 4).join('\n')));
    await p.goto(`http://localhost:5202/dev/fighter.html?${query}`);
    await p.waitForFunction(() => window.__ready === true, null, { timeout: 20000 }).catch(() => console.log('timeout', name));
    await p.screenshot({ path: `.shots/fighter/${name}.png` });
    await p.close();
  }
}
await Promise.all([worker(), worker(), worker()]);
await b.close();
