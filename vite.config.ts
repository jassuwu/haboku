import { defineConfig } from 'vite';

// The game server (src/server/index.ts) listens on 8787 in dev and also serves
// dist/ in production, so the whole game lives on one origin and one port.
const server = process.env.HABOKU_SERVER ?? 'http://localhost:8787';

export default defineConfig({
  server: {
    port: Number(process.env.PORT ?? 5173),
    host: true,
    proxy: {
      '/ws': { target: server.replace('http', 'ws'), ws: true },
      '/api': { target: server },
    },
  },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1500 },
});
