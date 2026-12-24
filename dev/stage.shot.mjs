// node dev/stage.shot.mjs name "level=yama&seed=1" [name query ...] [--w=1600 --h=900]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const width = Number(flags.w ?? 1600);
const height = Number(flags.h ?? 900);
mkdirSync('.shots/stage', { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const jobs = [];
for (let i = 0; i + 1 < args.length; i += 2) jobs.push([args[i], args[i + 1]]);
const work = async () => {
  const p = await b.newPage({ viewport: { width, height } });
  let name = '';
  p.on('pageerror', (e) => console.log(name, 'pageerror', e.message, e.stack?.split('\n')[1]));
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(name, m.text().slice(0, 400)));
  const boot = async () => {
    await p.goto('http://localhost:5203/dev/stage.html?level=test&bare=1');
    await p.waitForFunction(() => window.booted, null, { timeout: 25000 });
  };
  await boot();
  for (let job; (job = jobs.shift()); ) {
    name = job[0];
    try {
      const cpu = await p.evaluate((q) => window.show(q), job[1]);
      await p.screenshot({ path: `.shots/stage/${name}.png` });
      if (cpu && job[1].includes('perf')) console.log(job[1].slice(0, 40), 'cpu', cpu.toFixed(3), 'ms  setup', (await p.evaluate(() => window.setup)).join(' '));
    } catch (e) {
      console.log(name, 'FAILED', e.message.split('\n')[0]);
      if (!job[2]) jobs.push([...job, true]);
      await boot().catch(() => {});
    }
  }
  await p.close();
};
await Promise.all(Array.from({ length: Math.min(2, jobs.length) }, work));
await b.close();
