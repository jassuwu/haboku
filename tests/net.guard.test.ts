/** The server against people who are not here to play. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { withLimits } from '../src/server/bun.ts';
import { addressOf, household, sameSite } from '../src/server/caller.ts';
import { startServer, type Server } from '../src/server/server.ts';
import { PROTOCOL } from '../src/shared/net/protocol.ts';
import { fakeBot, fakeSim } from './net.fake.ts';

let server: Server;
let dist: string;
const logs: string[] = [];
beforeAll(async () => {
  dist = mkdtempSync(join(tmpdir(), 'haboku-guard-'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>haboku</title>');
  server = await startServer({ sim: fakeSim, makeBot: fakeBot, build: 'b', port: 0, host: '127.0.0.1', root: dist, httpBurst: 60, log: (m) => logs.push(m) });
});
afterAll(async () => {
  await server.stop();
  rmSync(dist, { recursive: true });
});

const dial = (headers: Record<string, string> = {}) =>
  new Promise<{ ws: WebSocket; status: number; closed: Promise<number> }>((ok) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { headers });
    const closed = new Promise<number>((r) => ws.on('close', r));
    ws.on('error', () => {});
    ws.on('open', () => ok({ ws, status: 101, closed }));
    ws.on('unexpected-response', (_q, res) => ok({ ws, status: res.statusCode ?? 0, closed }));
  });
const hello = JSON.stringify({ t: 'hello', v: PROTOCOL, build: 'b', mode: 'create', profile: { name: 'x', seal: 0 } });
const until = async (f: () => boolean) => {
  for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 10));
  return f();
};

describe('sockets', () => {
  it('only opens for our own page, or for programs', async () => {
    expect((await dial({ Origin: 'https://evil.example' })).status).toBe(403);
    expect((await dial({ Origin: 'null' })).status).toBe(403);
    for (const h of [{}, { Origin: `http://127.0.0.1:${server.port}` }]) {
      const c = await dial(h as Record<string, string>);
      expect(c.status).toBe(101);
      c.ws.terminate();
    }
  });

  it('hangs up on oversized messages and on garbage, and leaves nothing behind', async () => {
    for (const junk of [Buffer.alloc(5000), Buffer.from([1, 5, 9])]) {
      const c = await dial();
      c.ws.send(hello);
      expect(await until(() => server.hub.rooms.size === 1)).toBe(true);
      c.ws.send(junk);
      await c.closed;
    }
    expect(await until(() => server.hub.connections === 0)).toBe(true);
    expect(server.hub.players).toBe(0);
  });

  it('outlives a message that breaks something', async () => {
    const c = await dial();
    c.ws.send(hello);
    expect(await until(() => server.hub.players === 1)).toBe(true);
    for (const r of server.hub.rooms.values()) r.control = () => { throw new Error('surprise'); };
    c.ws.send('{"t":"ready","v":true}');
    await c.closed;
    expect(logs.join()).toContain('surprise');
    expect((await fetch(`http://127.0.0.1:${server.port}/api/health`)).status).toBe(200);
  });
});

describe('http', () => {
  it('stops listening to a body nobody asked for', async () => {
    const s = connect(server.port, '127.0.0.1');
    let got = '';
    s.on('data', (d) => (got += d));
    s.on('error', () => {});
    const closed = new Promise((r) => s.on('close', r));
    s.write('POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 900000000\r\n\r\n');
    const t = setInterval(() => s.write(Buffer.alloc(65536)), 5);
    await closed;
    clearInterval(t);
    expect(got).toContain('405');
  });

  it('forbids foreign scripts and frames, and slows down a flood', async () => {
    const base = `http://127.0.0.1:${server.port}/`;
    const csp = (await fetch(base)).headers.get('content-security-policy')!;
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain('frame-ancestors');
    const seen = new Set<number>();
    for (let i = 0; i < 40 && !seen.has(429); i++) for (const r of await Promise.all(Array.from({ length: 40 }, () => fetch(base + 'api/health', { headers: { 'cf-connecting-ip': '10.1.1.1' } })))) seen.add(r.status);
    expect([...seen].sort()).toEqual([200, 429]);
    expect((await fetch(base + 'api/health', { headers: { 'cf-connecting-ip': '10.1.1.2' } })).status).toBe(200);
  });
});

describe('who is calling', () => {
  const req = (remoteAddress: string, headers: Record<string, string> = {}) => ({ headers, socket: { remoteAddress } }) as unknown as Parameters<typeof addressOf>[0];
  it('believes only the proxy in front', () => {
    expect(addressOf(req('9.9.9.9', { 'cf-connecting-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' }), undefined)).toBe('9.9.9.9');
    expect(addressOf(req('127.0.0.1', { 'cf-connecting-ip': '1.1.1.1' }), undefined)).toBe('1.1.1.1');
    expect(addressOf(req('10.0.0.1', { 'x-forwarded-for': '6.6.6.6, 2.2.2.2' }), 'forwarded')).toBe('2.2.2.2');
  });
  it('counts an IPv6 household once and leaves IPv4 alone', () => {
    expect(household('2001:db8:1:2::5')).toBe(household('2001:0DB8:1:2:ffff:1:2:3'));
    expect(household('2001:db8:1:2::5')).not.toBe(household('2001:db8:1:3::5'));
    expect(household('::ffff:10.1.2.3')).toBe('10.1.2.3');
    expect(household('?')).toBe('?');
  });
  it('compares pages by host, whatever the scheme', () => {
    const ok = (origin: string | undefined, host: string) => sameSite({ headers: { host, ...(origin === undefined ? {} : { origin }) } });
    expect(ok('https://x.trycloudflare.com', 'x.trycloudflare.com')).toBe(true);
    expect(ok('https://x.trycloudflare.com', 'x.trycloudflare.com:443')).toBe(true);
    expect(ok('http://localhost:5173', 'localhost:8787')).toBe(false);
    expect(ok('https://x.trycloudflare.com.evil.example', 'x.trycloudflare.com')).toBe(false);
    expect(ok(undefined, 'x')).toBe(true);
    expect(ok('null', '')).toBe(false);
    expect(sameSite({ headers: { origin: 'https://play.example', host: '127.0.0.1:8787', 'x-forwarded-host': 'play.example' } })).toBe(true);
  });
});

it('slips its limits into Bun.serve, and puts it back', () => {
  const g = globalThis as { Bun?: unknown };
  const had = g.Bun;
  const calls: Record<string, unknown>[] = [];
  const serve = (o: Record<string, unknown>) => calls.push(o);
  try {
    const bun = { serve };
    g.Bun = bun;
    withLimits(1024, 2048, () => (g.Bun as { serve: typeof serve }).serve({ port: 1, websocket: { a: 1 } }));
    expect(calls).toEqual([{ port: 1, maxRequestBodySize: 2048, websocket: { a: 1, maxPayloadLength: 1024 } }]);
    expect(bun.serve).toBe(serve);
  } finally {
    if (had === undefined) delete g.Bun;
    else g.Bun = had;
  }
});
