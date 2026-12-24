/** Link previews: what a chat app's crawler reads when somebody pastes a room link. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, type Server } from '../src/server/server.ts';
import { fakeBot, fakeSim } from './net.fake.ts';

const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let server: Server;
let dist: string;
beforeAll(async () => {
  dist = mkdtempSync(join(tmpdir(), 'haboku-shell-'));
  writeFileSync(join(dist, 'index.html'), source);
  server = await startServer({ sim: fakeSim, makeBot: fakeBot, build: 'x', port: 0, host: '127.0.0.1', root: dist });
});
afterAll(async () => {
  await server.stop();
  rmSync(dist, { recursive: true });
});

/** fetch() will not let us lie about Host. */
const get = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Promise<{ status: number; headers: Record<string, unknown>; body: Buffer }>((ok, fail) => {
    const r = request({ port: server.port, host: '127.0.0.1', path, method, headers }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (d: Buffer) => parts.push(d));
      res.on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts) }));
    });
    r.on('error', fail);
    r.end();
  });
const og = (html: string | Buffer, p: string) => [...String(html).matchAll(new RegExp(`<meta property="og:${p}" content="([^"]*)"`, 'g'))].map((m) => m[1]);
const image = og(source, 'image')[0]!;
const tunnel = { host: 'quiet-ink-falls.trycloudflare.com', 'x-forwarded-proto': 'https' };

describe('app shell', () => {
  it('invites to the room, with absolute addresses', async () => {
    const { body } = await get('/r/kxrt', tunnel);
    expect(og(body, 'title')).toEqual(['Room KXRT · Haboku 破墨']);
    expect(og(body, 'description')).toEqual(['You have been challenged. Open the link to join the fight.']);
    expect(og(body, 'url')).toEqual(['https://quiet-ink-falls.trycloudflare.com/r/KXRT']);
    expect(og(body, 'image')).toEqual(['https://quiet-ink-falls.trycloudflare.com' + image]);
    expect(og(body, 'image:width')).toEqual(og(source, 'image:width'));
  });

  it('keeps the usual words on the front page and for codes that cannot exist', async () => {
    for (const path of ['/', '/r/', '/r/nope5', '/r/%22%3E%3Cscript%3E', '/r/%', '/r/FCKK']) {
      const { status, body } = await get(path, { host: '192.168.1.20:8787' });
      expect(status, path).toBe(200);
      expect(og(body, 'title'), path).toEqual(og(source, 'title'));
      expect(og(body, 'url'), path).toEqual(['http://192.168.1.20:8787/']);
    }
  });

  it('never repeats a forged host', async () => {
    for (const host of ['x"><script>alert(1)</script>', 'a b', 'evil.com/path', 'user@evil.com', 'a.com:99999', "x'y", '$&.com', '[::1"]', '-a.com', 'é.com']) {
      const { status, body } = await get('/r/KXRT', { host: Buffer.from(host).toString('latin1') });
      if (status === 400) continue; // the HTTP parser was stricter than we are
      expect(og(body, 'url'), host).toEqual([]);
      expect(og(body, 'image'), host).toEqual([image]);
      expect(String(body)).not.toContain('alert(1)');
    }
    const odd = await get('/', { host: 'ok.example', 'x-forwarded-proto': 'javascript' });
    expect(og(odd.body, 'url')).toEqual(['http://ok.example/']);
  });

  it('caches and compresses each version as its own', async () => {
    const plain = await get('/r/KXRT', tunnel);
    expect(plain.headers).toMatchObject({ 'cache-control': 'no-cache', vary: 'Accept-Encoding', 'content-length': String(plain.body.length) });
    const brotli = await get('/r/KXRT', { ...tunnel, 'accept-encoding': 'gzip, br' });
    const gzip = await get('/r/KXRT', { ...tunnel, 'accept-encoding': 'gzip' });
    expect([brotli.headers['content-encoding'], gzip.headers['content-encoding']]).toEqual(['br', 'gzip']);
    expect(brotliDecompressSync(brotli.body).equals(plain.body)).toBe(true);
    expect(gunzipSync(gzip.body).equals(plain.body)).toBe(true);

    const tag = String(plain.headers.etag);
    expect((await get('/r/KXRT', { ...tunnel, 'if-none-match': tag })).status).toBe(304);
    // Another room or another address is another page.
    expect((await get('/r/KXRV', { ...tunnel, 'if-none-match': tag })).status).toBe(200);
    expect((await get('/r/KXRT', { host: 'other.example', 'if-none-match': tag })).status).toBe(200);

    const head = await get('/r/KXRT', { ...tunnel, 'accept-encoding': 'br' }, 'HEAD');
    expect(head.body.length).toBe(0);
    expect(head.headers['content-length']).toBe(String(brotli.body.length));
  });
});
