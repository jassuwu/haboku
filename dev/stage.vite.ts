/** npx vite --config dev/stage.vite.ts: the usual server without hot reload, so that edits
 *  do not reload the page in the middle of a screenshot. */
import { defineConfig, mergeConfig } from 'vite';
import base from '../vite.config.ts';

export default mergeConfig(base, defineConfig({ root: new URL('..', import.meta.url).pathname, server: { port: 5203, strictPort: true, hmr: false } }));
