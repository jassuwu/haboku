/** The whole backend: one process, one port. Runs under Bun and under Node 22+. */
import { fileURLToPath } from 'node:url';
import { makeBot } from '../shared/bot/index.ts';
import { BUILD } from '../shared/net/version.ts';
import * as sim from '../shared/sim/index.ts';
import { startServer } from './server.ts';

/** A typo in a limit must not turn it off. */
const count = (name: string): number | undefined => {
  const v = process.env[name];
  if (!v) return undefined;
  if (!/^\d+$/.test(v)) throw new Error(`${name} should be a whole number, not "${v}".`);
  return Number(v);
};
const rooms = count('MAX_ROOMS');
const perAddress = count('MAX_PER_ADDRESS');

const port = count('PORT') ?? 8787;
const server = await startServer({
  sim,
  makeBot,
  build: BUILD,
  port,
  host: process.env.HOST ?? '0.0.0.0',
  root: process.env.DIST ?? fileURLToPath(new URL('../../dist', import.meta.url)),
  // A tunnel on this machine is recognised by itself.
  ...(process.env.FLY_APP_NAME ? { proxy: 'fly' as const } : process.env.TRUST_PROXY === '1' ? { proxy: 'forwarded' as const } : {}),
  limits: {
    ...(rooms === undefined ? {} : { rooms }),
    ...(perAddress === undefined ? {} : { perAddress }),
  },
  log: (m) => console.log(`${new Date().toISOString()} ${m}`),
});
console.log(`HABOKU ${BUILD} listening on http://localhost:${server.port}`);

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    if (stopping) process.exit(1);
    stopping = true;
    void server.stop().then(() => process.exit(0));
  });
}
