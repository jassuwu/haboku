// node dev/ink-check.mjs   robustness of the renderer: prints one line per check
import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const open = async (query, o = {}, init) => {
  const page = await browser.newPage({ viewport: { width: o.w ?? 1200, height: o.h ?? 675 }, deviceScaleFactor: o.dpr ?? 1 });
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push(e.message.slice(0, 300)));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && page.errs.push(m.text().slice(0, 300)));
  if (init) await page.addInitScript(init);
  await page.goto(`http://localhost:5201/dev/ink.html?${query}`);
  await page.waitForFunction(() => window.__scene);
  await page.evaluate(() => window.__scene.ready);
  await page.evaluate(() => {
    const s = window.__scene, gl = s.ink.canvas.getContext('webgl2');
    window.gl = gl;
    /** Average of a coarse grid of pixels, right after drawing. */
    window.grab = (dt = 0) => {
      s.frame(dt);
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px;
    };
    window.diff = (a, b) => { let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]); return d / (a.length / 4); };
  });
  return page;
};
const say = (n, ok, x = '') => console.log(ok ? 'ok  ' : 'FAIL', n, x);
const ok = async (n, page, f, test) => { const v = await page.evaluate(f); const e = await page.evaluate(() => gl.getError()); say(n, test(v) && !e && !page.errs.length, JSON.stringify(v) + (e ? ' glError ' + e : '') + page.errs.join(' | ')); };

for (const scene of ['strokes', 'splats', 'burst', 'bake', 'kanji', 'giant', 'washes', 'seal', 'image', 'impact', 'sea', 'fight', 'stress', 'pull', 'tone']) {
  const p = await open(`scene=${scene}&t=1`);
  await ok(`scene ${scene}`, p, () => 0, () => true);
  await p.close();
}
let p = await open('scene=bake&t=6');
await ok('context loss: painting comes back', p, async () => {
  const a = grab(), x = gl.getExtension('WEBGL_lose_context');
  x.loseContext(); await new Promise((r) => setTimeout(r, 200));
  for (let i = 0; i < 3; i++) window.__scene.frame(1 / 60);
  x.restoreContext(); await new Promise((r) => setTimeout(r, 400));
  for (let i = 0; i < 360; i++) window.__scene.frame(1 / 60);
  return +diff(a, grab()).toFixed(2);
}, (v) => v < 4);
await p.close();
p = await open('scene=bake&t=6');
await ok('quality switch keeps the painting', p, () => {
  const ink = window.__scene.ink, a = grab();
  ink.quality = 'low'; for (let i = 0; i < 5; i++) window.__scene.frame(1 / 60);
  const low = [ink.canvas.width, ink.canvas.height];
  ink.quality = 'high'; for (let i = 0; i < 5; i++) window.__scene.frame(1 / 60);
  return { low, diff: +diff(a, grab()).toFixed(2) };
}, (v) => v.diff < 5);
await p.setViewportSize({ width: 700, height: 900 });
await p.waitForTimeout(200);
await ok('resize', p, () => { grab(); const i = window.__scene.ink; return [i.width, i.height, i.canvas.width, i.canvas.height]; }, (v) => v[0] === 700 && v[3] === 900);
await ok('toWorld inverts toScreen', p, () => { const i = window.__scene.ink; i.begin({ x: 300, y: 200, zoom: 1.7, rot: 0.3 }, 0, 0); const s = i.toScreen(123, 456), w = i.toWorld(s.x, s.y); i.end(); return [w.x, w.y].map((v) => +v.toFixed(4)); }, (v) => v[0] === 123 && v[1] === 456);
for (const w of [640, 2400, 4096, 9000]) await ok(`export ${w}`, p, `(async () => { const b = await window.__scene.ink.exportPainting({ width: ${w}, extra: (r) => r.dot(960, 540, 60, 0xd8341c) }); const i = await createImageBitmap(b); return [i.width, i.height, b.type, (b.size / 1e6).toFixed(1) + ' MB']; })()`, (v) => v[2] === 'image/png');
await p.close();
p = await open('scene=splats&t=1');
await ok('sheet settles: no wet work left', p, () => {
  const s = window.__scene; let n = 0; const f = gl.drawArraysInstanced.bind(gl); gl.drawArraysInstanced = (...a) => { n++; f(...a); };
  const per = []; for (let k = 0; k < 9; k++) { n = 0; for (let i = 0; i < 60; i++) s.frame(1 / 60); per.push(n); }
  const a = grab(); for (let i = 0; i < 60; i++) s.frame(1 / 60);
  return { passesPerSecond: per, drift: diff(a, grab()) };
}, (v) => v.passesPerSecond.at(-1) === 0 && v.drift === 0);
await p.close();
const shots = [];
for (let i = 0; i < 2; i++) { p = await open('scene=fight&t=2'); shots.push(await p.evaluate(() => { const a = grab(); let h = 7; for (let i = 0; i < a.length; i++) h = (Math.imul(h, 31) + a[i]) | 0; return h; })); await p.close(); }
say('deterministic', shots[0] === shots[1], shots.join(' '));
p = await open('scene=fight&t=3', {}, () => { const g = WebGL2RenderingContext.prototype.getExtension; WebGL2RenderingContext.prototype.getExtension = function (n) { return n.startsWith('EXT_color_buffer') ? null : g.call(this, n); }; });
await ok('no float targets: 8-bit fallback', p, () => 0, () => true);
await p.screenshot({ path: '.shots/ink/fallback.png' });
await p.close();
p = await open('scene=stress&t=1&q=low', { w: 390, h: 844, dpr: 3 });
await ok('phone', p, () => [gl.drawingBufferWidth, gl.drawingBufferHeight], () => true);
await p.screenshot({ path: '.shots/ink/phone.png' });
await ok('destroy', p, () => { window.__scene.ink.destroy(); return 0; }, () => true);
await browser.close();
