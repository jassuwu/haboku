// node dev/stage.sheet.mjs out.png cols a.png b.png ...   contact sheet of screenshots, labelled
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
const [out, cols, ...files] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 200 } });
await p.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},1fr);align-content:start;gap:6px;background:#333">${files
  .map((f) => `<div style="position:relative"><img style="width:100%;display:block" src="data:image/png;base64,${readFileSync(f).toString('base64')}"><b style="position:absolute;left:6px;top:4px;font:14px sans-serif;color:#06c">${f.split('/').pop()}</b></div>`)
  .join('')}</body>`);
await p.waitForTimeout(300);
await p.screenshot({ path: out, fullPage: true });
await b.close();
