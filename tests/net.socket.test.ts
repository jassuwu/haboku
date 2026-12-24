/** The real server on a real port with real sockets, and several headless clients at once. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OnlineSession } from '../src/client/net/online.ts';
import { webDial } from '../src/client/net/wire.ts';
import { startServer, type Server } from '../src/server/server.ts';
import { makeBot } from '../src/shared/bot/index.ts';
import { BUILD } from '../src/shared/net/version.ts';
import * as sim from '../src/shared/sim/index.ts';
import { Btn, Phase } from '../src/shared/types.ts';

let server: Server;
let dist: string;
let base: string;
const sessions: OnlineSession[] = [];
const timers: ReturnType<typeof setInterval>[] = [];

beforeAll(async () => {
  dist = mkdtempSync(join(tmpdir(), 'haboku-dist-'));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>haboku</title>' + ' '.repeat(2000));
  writeFileSync(join(dist, 'assets', 'app-Bx3f9QzK.js'), 'console.log(1);'.repeat(200));
  writeFileSync(join(dist, 'song.mp3'), Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256)));
  server = await startServer({ sim, makeBot, build: BUILD, port: 0, host: '127.0.0.1', root: dist });
  base = `http://127.0.0.1:${server.port}`;
}, 30_000);
afterAll(async () => {
  timers.forEach(clearInterval);
  sessions.forEach((s) => s.leave());
  await server.stop();
  rmSync(dist, { recursive: true });
}, 30_000);

const client = (hello: ConstructorParameters<typeof OnlineSession>[1]) => {
  const s = new OnlineSession(
    {
      sim, build: BUILD, dial: webDial(`ws://127.0.0.1:${server.port}/ws`), now: () => performance.now(),
      later(ms, fn) {
        const t = setTimeout(fn, ms);
        return () => clearTimeout(t);
      },
    },
    hello,
  );
  sessions.push(s);
  return s.connect();
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('http', () => {
  it('serves the app with the right headers', async () => {
    const home = await fetch(base + '/', { headers: { 'accept-encoding': 'br' } });
    expect(home.headers.get('content-type')).toContain('text/html');
    expect(home.headers.get('cache-control')).toBe('no-cache');
    expect(home.headers.get('content-encoding')).toBe('br');
    expect(await home.text()).toContain('<title>haboku');
    const room = await fetch(base + '/r/KXRT');
    expect(await room.text()).toContain('<title>haboku');
    const js = await fetch(base + '/assets/app-Bx3f9QzK.js');
    expect(js.headers.get('cache-control')).toContain('immutable');
    expect(js.headers.get('content-type')).toContain('text/javascript');
    const again = await fetch(base + '/', { headers: { 'if-none-match': home.headers.get('etag')! } });
    expect(again.status).toBe(304);
    const part = await fetch(base + '/song.mp3', { headers: { range: 'bytes=10-19' } });
    expect(part.status).toBe(206);
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  });
  it('keeps to its own directory', async () => {
    for (const p of ['/nope.js', '/assets/', '/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2fetc/passwd', '/a%00b', '/%', '/api/nope']) {
      expect((await fetch(base + p)).status, p).toBeGreaterThanOrEqual(400);
    }
    expect((await fetch(base + '/', { method: 'POST' })).status).toBe(405);
  });
  it('answers health and public rooms', async () => {
    expect(await (await fetch(base + '/api/health')).json()).toMatchObject({ ok: true, build: BUILD });
    expect(await (await fetch(base + '/api/rooms/public')).json()).toEqual({ rooms: 0, players: 0 });
  });
});

describe('a room, from outside', () => {
  it('says who is waiting there, 404s on the rest and tires of guesses', async () => {
    const s = await client({ mode: 'create', profile: { name: '<b>Aki', seal: 1 } });
    const ask = (code: string) => fetch(`${base}/api/room/${code}`);
    const r = await ask(s.room.code);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('application/json');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ host: '<b>Aki', players: 1, max: 6, playing: false });
    const other = s.room.code === 'ZZZZ' ? 'XZZZ' : 'ZZZZ';
    for (const c of [other, 'nope', '%00', `${s.room.code}/x`]) expect((await ask(c)).status, c).toBe(404);
    let last = 0;
    for (let i = 0; i < 40 && last !== 429; i++) last = (await ask(other)).status;
    expect(last).toBe(429);
    s.leave();
    await wait(200);
  });
});

describe('play', { timeout: 60_000 }, () => {
  it('eight headless clients in three rooms fight for a while', async () => {
    const hosts = await Promise.all([0, 1].map((i) => client({ mode: 'create', profile: { name: 'H' + i, seal: i } })));
    const guests = await Promise.all(hosts.flatMap((h) => [1, 2].map((i) => client({ mode: 'join', code: h.room.code, profile: { name: 'G' + i, seal: i } }))));
    const strangers = await Promise.all([client({ mode: 'quick', profile: { name: 'S1', seal: 3 } }), wait(300).then(() => client({ mode: 'quick', profile: { name: 'S2', seal: 4 } }))]);
    const all = [...hosts, ...guests, ...strangers];
    expect(strangers[1]!.room.code).toBe(strangers[0]!.room.code);
    expect(server.hub.rooms.size).toBe(3);
    expect(await (await fetch(base + '/api/rooms/public')).json()).toEqual({ rooms: 1, players: 2 });

    let events = 0;
    let n = 0;
    timers.push(
      setInterval(() => {
        n++;
        all.forEach((s, i) => {
          const k = Math.floor(n / 20 + i * 1.7);
          s.setInput((k % 3 === 0 ? Btn.Left : Btn.Right) | (k % 4 === 0 ? Btn.Jump : 0) | (n % 25 < 3 ? Btn.Attack : 0), Math.sin(n / 30 + i));
          s.update(performance.now());
          events += s.takeEvents().length;
        });
      }, 16),
    );
    hosts.forEach((h) => h.start());
    await wait(5000);
    for (const h of hosts) expect(h.view.phase).not.toBe(Phase.Lobby);
    for (const s of all) {
      expect(s.room.members.length).toBeGreaterThanOrEqual(2);
      expect(s.view.players.filter((p) => p.active).length).toBeGreaterThanOrEqual(2);
      expect(s.stats.rtt).toBeLessThan(100);
      expect(s.stats.lead).toBeGreaterThanOrEqual(0);
      expect(s.stats.lead).toBeLessThan(20);
    }
    expect(events).toBeGreaterThan(20);
    const [room] = [...server.hub.rooms.values()];
    console.log(`rtt ${all[0]!.stats.rtt.toFixed(1)} ms, lead ${all[0]!.stats.lead}, ${(room!.sent.bytes / room!.sent.snapshots).toFixed(0)} B per snapshot, missing ${room!.inputStats.missing}/${room!.inputStats.punctual}`);

    // Everyone leaves; the rooms and the loop go with them.
    all.forEach((s) => s.leave());
    await wait(300);
    expect(server.hub.rooms.size).toBe(0);
    expect(server.hub.connections).toBe(0);
  });

  it('turns away an outdated tab', async () => {
    const s = new OnlineSession(
      { sim, build: 'yesterday', dial: webDial(`ws://127.0.0.1:${server.port}/ws`), now: () => performance.now(), later: (ms, fn) => (setTimeout(fn, ms), () => {}) },
      { mode: 'create', profile: { name: 'Old', seal: 0 } },
    );
    await expect(s.connect()).rejects.toThrow(/Refresh the page/);
  });
});
