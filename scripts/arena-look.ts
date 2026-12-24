/**
 * Contact sheets of bot fights, for judging them by eye.
 *   bun scripts/arena-look.ts yama:1 san:4:from=300:every=8
 *   bun scripts/arena-look.ts yama:graph        where bots can go  
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const out = '.shots/bots';
mkdirSync(out, { recursive: true });
// Bundled rather than served: nobody's hot reload gets in the way of a picture.
const dir = mkdtempSync(join(tmpdir(), 'haboku-bots-'));
execFileSync('bun', ['build', 'dev/bots.ts', '--format', 'iife', '--outfile', join(dir, 'bots.js')], { stdio: 'pipe' });
writeFileSync(join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><body style="margin:0"><canvas id="c" style="display:block"></canvas><script src="bots.js"></script>');
const b = await chromium.launch();
await Promise.all(
  process.argv.slice(2).map(async (a) => {
    const [level, seed = '1', ...rest] = a.split(':');
    const o = Object.fromEntries(rest.map((r) => r.split('=')));
    const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    await p.goto(`file://${dir}/index.html?still&level=${level}&seed=${seed === 'graph' ? 1 : seed}&n=${o.n ?? 4}&skill=${o.skill ?? 1}`);
    await p.waitForFunction('window.sheet');
    const cols = Number(o.cols ?? 4);
    const rows = Number(o.rows ?? 4);
    if (seed === 'graph') await p.evaluate(() => window.graph());
    else await p.evaluate((q) => void window.sheet(q), { from: Number(o.from ?? 110), every: Number(o.every ?? 14), cols, rows, scale: Number(o.scale ?? 0.25) });
    const f = `${out}/${level}-${seed}${o.from ? '-' + o.from : ''}.png`;
    await p.locator('canvas').screenshot({ path: f });
    console.log(f);
    await p.close();
  }),
);
await b.close();
