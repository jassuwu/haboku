/**
 * How many rooms fit on a machine? Starts the real server as its own process, fills it with
 * headless players that send real inputs, and reads the server's CPU time from the OS.
 *
 *   bun scripts/net-load.ts [--rooms 20] [--players 6] [--bots 0] [--seconds 15] [--runtime bun|node]
 */
import { execFileSync, spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { Writer } from '../src/shared/net/bytes.ts';
import { makeBatch, PROTOCOL, TICK_MS, writeInputs, type ServerMsg } from '../src/shared/net/protocol.ts';
import { gridAngle } from '../src/shared/net/snapshot.ts';
import { BUILD } from '../src/shared/net/version.ts';
import { Btn } from '../src/shared/types.ts';

const arg = (k: string, d: string) => (process.argv.includes('--' + k) ? process.argv[process.argv.indexOf('--' + k) + 1]! : d);
const rooms = Number(arg('rooms', '20'));
const players = Number(arg('players', '6'));
const bots = Number(arg('bots', '0'));
const seconds = Number(arg('seconds', '15'));
const runtime = arg('runtime', 'bun');
const port = Number(arg('port', '8806'));

const entry = new URL('../src/server/index.ts', import.meta.url).pathname;
const server = spawn(runtime, runtime === 'node' ? ['--experimental-strip-types', '--no-warnings', entry] : [entry], {
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAX_PER_ADDRESS: '5000', MAX_ROOMS: '1000' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** CPU seconds the server has used so far. */
function cpu(): number {
  const t = execFileSync('ps', ['-o', 'time=', '-p', String(server.pid)], { encoding: 'utf8' }).trim();
  return t.split(':').reduce((a, x) => a * 60 + Number(x), 0);
}

interface Client {
  ws: WebSocket;
  frame: number;
  bytes: number;
  snapshots: number;
}
const clients: Client[] = [];
let trouble = 0;

/** `from`: pretend address, so per-address limits see many homes. Honoured on loopback only. */
function join(from: string, hello: object): Promise<{ c: Client; code: string }> {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { 'x-forwarded-for': from } });
    ws.binaryType = 'arraybuffer';
    const c: Client = { ws, frame: -1, bytes: 0, snapshots: 0 };
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL, build: BUILD, profile: { name: 'Load', seal: 0 }, ...hello }));
    ws.onerror = () => fail(new Error('socket error'));
    ws.onclose = () => trouble++;
    ws.onmessage = (e) => {
      if (typeof e.data === 'string') {
        const m = JSON.parse(e.data) as ServerMsg;
        if (m.t === 'welcome') ok({ c, code: m.room.code });
        if (m.t === 'error') fail(new Error(m.message));
        return;
      }
      const b = new Uint8Array(e.data as ArrayBuffer);
      c.bytes += b.length;
      c.snapshots++;
      // Just enough of the head to stay a few frames ahead: type, flags, frame.
      let f = 0;
      let k = 1;
      for (let i = 2; ; i++) {
        f += (b[i]! & 127) * k;
        if (b[i]! < 128) break;
        k *= 128;
      }
      if (c.frame < f || c.frame > f + 12) c.frame = f + 4;
    };
    clients.push(c);
  });
}

try {
  let up = false;
  for (let i = 0; i < 100 && !up; i++) {
    await wait(100);
    up = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false);
  }
  if (!up) throw new Error('server did not start');

  for (let r = 0; r < rooms; r++) {
    const from = `10.0.${r >> 8}.${r & 255}`;
    const { c, code } = await join(from, { mode: 'create', settings: { target: 10 } });
    await Promise.all(Array.from({ length: players - 1 }, () => join(from, { mode: 'join', code })));
    for (let b = 0; b < bots; b++) c.ws.send(JSON.stringify({ t: 'bot', skill: 1 }));
    c.ws.send(JSON.stringify({ t: 'start' }));
  }

  const w = new Writer();
  const batch = makeBatch();
  batch.n = 1;
  let n = 0;
  const t0 = performance.now();
  const drive = setInterval(() => {
    while (n * TICK_MS < performance.now() - t0) {
      n++;
      clients.forEach((c, i) => {
        if (c.frame < 0) return;
        const k = Math.floor(n / 17 + i * 2.3);
        batch.first = c.frame++;
        batch.buttons[0] = (k % 3 ? Btn.Right : Btn.Left) | (k % 5 === 0 ? Btn.Jump : 0) | (n % 30 < 10 ? Btn.Attack : 0);
        batch.aim[0] = gridAngle(Math.sin(n / 40 + i) * 3);
        writeInputs(w.reset(), batch);
        c.ws.send(w.done());
      });
    }
  }, 4);

  await wait(2000);
  const c0 = cpu();
  const s0 = performance.now();
  const b0 = clients.reduce((a, c) => a + c.bytes, 0);
  const m0 = clients.reduce((a, c) => a + c.snapshots, 0);
  await wait(seconds * 1000);
  const took = (performance.now() - s0) / 1000;
  const used = cpu() - c0;
  const bytes = clients.reduce((a, c) => a + c.bytes, 0) - b0;
  const snaps = clients.reduce((a, c) => a + c.snapshots, 0) - m0;
  const health = (await (await fetch(`http://127.0.0.1:${port}/api/health`)).json()) as { load: number; memory: number; rooms: number; players: number };
  clearInterval(drive);
  console.log(
    [
      `${runtime}: ${health.rooms} rooms, ${health.players} players${bots ? `, ${bots} bots per room` : ''}, ${took.toFixed(1)} s`,
      `server CPU ${((100 * used) / took).toFixed(1)}% of one core (${((1000 * used) / took / rooms).toFixed(2)} ms/s per room), tick load ${(health.load * 100).toFixed(1)}%, ${health.memory} MB`,
      `snapshots ${(snaps / took / clients.length).toFixed(1)}/s each, ${(bytes / snaps).toFixed(0)} B avg, ${((bytes * 8) / took / clients.length / 1000).toFixed(1)} kbit/s down per player`,
      trouble ? `${trouble} connections dropped` : 'no connection dropped',
    ].join('\n'),
  );
} finally {
  for (const c of clients) {
    trouble = 0;
    c.ws.close();
  }
  server.kill();
}
process.exit(0);
