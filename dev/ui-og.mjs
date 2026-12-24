/** Paints src/client/ui/og.png, the picture a shared link shows. Run `bun scripts/fonts.ts` once first (it caches the full fonts), vite on 5204. */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const font = (f) => `data:font/ttf;base64,${readFileSync(`node_modules/.cache/haboku-fonts/${f}`).toString('base64')}`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto('http://localhost:5204/dev/ui.html?s=title');
await page.setContent(`<style>
  @font-face { font-family: Boku; src: url(${font('yujiboku_YujiBoku-Regular.ttf')}) }
  @font-face { font-family: Syuku; src: url(${font('yujisyuku_YujiSyuku-Regular.ttf')}) }
  body { margin: 0; width: 1200px; height: 630px; overflow: hidden; position: relative; background: var(--grain), #f0e6d2; color: #17130f; font-family: Syuku }
  .word { position: absolute; left: 52px; top: -6px; font: 520px/1 Boku; letter-spacing: -.03em; white-space: nowrap }
  h1 { position: absolute; left: 76px; bottom: 44px; margin: 0; font: 74px/1 Syuku; letter-spacing: -.075em; -webkit-text-stroke: 1.5px }
  p { position: absolute; left: 356px; bottom: 50px; margin: 0; font: 33px/1.2 Syuku; letter-spacing: -.07em; word-spacing: .14em; color: #54493c }
  i { position: absolute; right: 58px; bottom: 40px; width: 104px; height: 104px; background: #c8301c; -webkit-mask: var(--seal) 0 0/100% 100% }
</style><div class="word">破墨</div><h1>Haboku</h1><p>Fight your friends on giant brushstrokes</p><i></i>`);
await page.evaluate(async () => {
  const { paintMarks, sealMask } = await import('/src/client/ui/brush.ts');
  const set = (n, u) => document.documentElement.style.setProperty(`--${n}`, u);
  await paintMarks(set);
  await document.fonts.ready;
  // The seal is carved with the page's own font name.
  document.fonts.add(await new FontFace('Yuji Boku', getComputedStyle(document.body) && [...document.styleSheets[0].cssRules][0].style.src).load());
  set('seal', await sealMask('闘'));
});
await page.waitForTimeout(300);
await page.screenshot({ path: 'src/client/ui/og.png' });
await browser.close();
