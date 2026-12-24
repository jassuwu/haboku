// The real app with bots in it: node dev/fighter.app.mjs   (needs vite on 5202) -> .shots/fighter/app-*.png
import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--mute-audio'] });
async function visit(name, enter, shots, gap) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const seen = new Set();
  const say = (s) => !seen.has(s) && seen.add(s) && console.log(name, s);
  p.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && say(m.type() + ' ' + m.text().slice(0, 200)));
  p.on('pageerror', (e) => say('pageerror ' + e.message + ' ' + e.stack?.split('\n').slice(1, 4).join(' ')));
  await p.goto('http://localhost:5202/');
  await p.waitForTimeout(2500);
  await enter(p);
  for (let i = 0; i < shots; i++) {
    await p.waitForTimeout(gap);
    await p.screenshot({ path: `.shots/fighter/app-${name}${i}.png` });
  }
  const ms = await p.evaluate(() => new Promise((ok) => {
    const t = [];
    let last = performance.now();
    const f = (n) => { t.push(n - last); last = n; t.length < 240 ? requestAnimationFrame(f) : ok(t.sort((a, b) => a - b)); };
    requestAnimationFrame(f);
  }));
  console.log(name, 'frame ms p50', ms[120].toFixed(1), 'p95', ms[228].toFixed(1), 'max', ms[239].toFixed(1));
  await p.close();
}
await visit('title', async () => {}, 4, 1600);
await visit('play', async (p) => {
  await p.keyboard.press('Escape').catch(() => {});
  const words = await p.$$eval('button', (els) => els.filter((e) => e.offsetParent).map((e) => e.getAttribute('aria-label') || e.textContent));
  console.log('buttons', JSON.stringify(words).slice(0, 600));
  for (const t of [/practice|bots|alone/i, /^(start|fight|begin|go)/i]) {
    const el = p.getByRole('button', { name: t }).first();
    if (await el.count()) await el.click({ timeout: 3000 }).catch((e) => console.log('click', String(t), e.message.slice(0, 120)));
    await p.waitForTimeout(700);
  }
}, 6, 2600);
await b.close();
