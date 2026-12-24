// node dev/ink-perf.mjs  -> frame time of the stress scene, GPU included (each frame is flushed with a 1px readback)
import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
const cases = process.argv[2] ? [process.argv.slice(2)] : [
  ['scene=stress', 2], ['scene=stress', 1], ['scene=stress&wet=0', 2], ['scene=stress&q=low', 2], ['scene=stress&n=600', 2], ['scene=paper', 2], ['scene=fight', 2],
];
for (const [query, dpr] of cases) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: +(dpr ?? 2) });
  page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 400)));
  await page.goto(`http://localhost:5201/dev/ink.html?${query}&t=1`);
  await page.waitForFunction(() => window.__scene);
  await page.evaluate(() => window.__scene.ready);
  const r = await page.evaluate(async () => {
    const s = window.__scene, gl = s.ink.canvas.getContext('webgl2'), px = new Uint8Array(4), a = [], c = [];
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    for (let i = 0; i < 240; i++) {
      const t = performance.now();
      s.frame(1 / 60);
      const m = performance.now();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      a.push(performance.now() - t); c.push(m - t);
    }
    // true GPU time, when the driver exposes timer queries: not inflated by other processes' CPU load
    const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2'), g = [];
    if (tq) for (let i = 0; i < 120; i++) {
      const q = gl.createQuery();
      gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
      s.frame(1 / 60);
      gl.endQuery(tq.TIME_ELAPSED_EXT);
      gl.flush();
      for (let k = 0; k < 200 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); k++) await new Promise((r) => setTimeout(r, 1));
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(tq.GPU_DISJOINT_EXT)) g.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
    }
    const st = (v) => { v = v.slice(20).sort((x, y) => x - y); return `mean ${(v.reduce((x, y) => x + y, 0) / v.length).toFixed(2)} p50 ${v[v.length >> 1].toFixed(2)} p95 ${v[(v.length * 0.95) | 0].toFixed(2)} max ${v.at(-1).toFixed(2)}`; };
    return `${gl.drawingBufferWidth}x${gl.drawingBufferHeight} total ms: ${st(a)} | cpu ms: ${st(c)} | gpu ms: ${g.length > 30 ? st(g) : 'n/a ' + g.length} | ${ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)}`;
  });
  console.log(`${query} dpr${dpr}: ${r}`);
  await page.close();
}
await browser.close();
