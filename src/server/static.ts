/** Serves the built client: right types, long caching for hashed files, brotli/gzip, ranges for audio. */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { APP_ROUTE, CSP, originOf, renderShell, roomOf } from './shell.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};
const SQUEEZE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.map', '.svg', '.txt', '.wasm', '.ttf', '.otf']);
/** Vite puts content hashes in everything under /assets. */
const HASHED = /^\/assets\/.+-[\w-]{8,}\.\w+$/;

const br = promisify(brotliCompress);
const gz = promisify(gzip);

interface Packed {
  tag: string;
  br: Promise<Buffer>;
  gzip: Promise<Buffer>;
}

/** Best encoding the browser takes, or null. */
function encoding(req: IncomingMessage): 'br' | 'gzip' | null {
  const accept = String(req.headers['accept-encoding'] ?? '');
  return /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
}
/** Weak comparison, as If-None-Match asks for. */
function unchanged(req: IncomingMessage, tag: string): boolean {
  const bare = (t: string) => t.replace(/^W\//, '');
  return !!req.headers['if-none-match']?.split(/,\s*/).some((t) => bare(t) === bare(tag));
}

export function makeStatic(root: string) {
  const packed = new Map<string, Packed>();

  async function squeeze(file: string, tag: string, how: 'br' | 'gzip'): Promise<Buffer> {
    let p = packed.get(file);
    if (!p || p.tag !== tag) {
      const raw = readFile(file);
      let brotli: Promise<Buffer> | null = null;
      let zipped: Promise<Buffer> | null = null;
      p = {
        tag,
        get br() {
          return (brotli ??= raw.then((b) => br(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } })));
        },
        get gzip() {
          return (zipped ??= raw.then((b) => gz(b, { level: 9 })));
        },
      };
      packed.set(file, p);
    }
    return p[how];
  }

  const tagOf = (ext: string, info: { size: number; mtimeMs: number }) =>
    `${SQUEEZE.has(ext) ? 'W/' : ''}"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;

  // Squeezing the game as hard as it goes takes a second. Do it before the first visitor asks.
  void readdir(join(root, 'assets')).then(async (names) => {
    for (const n of names) {
      const ext = extname(n).toLowerCase();
      const file = join(root, 'assets', n);
      if (SQUEEZE.has(ext)) await squeeze(file, tagOf(ext, await stat(file)), 'br');
    }
  }).catch(() => {});

  /**
   * The page itself. Its preview tags depend on the address it was asked for, so the tag is a
   * hash of the result, and nothing is kept per address: anyone can make up a Host.
   */
  async function shell(req: IncomingMessage, res: ServerResponse, file: string, path: string): Promise<void> {
    const html = renderShell(await readFile(file, 'utf8'), originOf(req), roomOf(path));
    const tag = `W/"${createHash('sha256').update(html).digest('base64url').slice(0, 22)}"`;
    const headers = {
      'Content-Type': TYPES['.html']!,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': CSP,
      Vary: 'Accept-Encoding',
      ETag: tag,
    };
    if (unchanged(req, tag)) {
      res.writeHead(304, headers).end();
      return;
    }
    const how = encoding(req);
    const raw = Buffer.from(html);
    const body = how === 'br' ? await br(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }) : how === 'gzip' ? await gz(raw) : raw;
    res.writeHead(200, { ...headers, ...(how ? { 'Content-Encoding': how } : {}), 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  return async function serve(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const app = APP_ROUTE.test(path);
    let file: string;
    try {
      file = normalize(join(root, app ? 'index.html' : decodeURIComponent(path)));
    } catch {
      return text(res, 400, 'Bad address.');
    }
    if (!file.startsWith(root + sep) || file.includes('\0')) return text(res, 404, 'Not found.');
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) {
      if (app) return text(res, 503, 'The client is not built yet. Run "bun run build", then reload.');
      return text(res, 404, 'Not found.');
    }

    if (app) return shell(req, res, file, path);

    const ext = extname(file).toLowerCase();
    // Weak where the bytes depend on the encoding.
    const tag = tagOf(ext, info);
    const headers: Record<string, string | number> = {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': HASHED.test(path) ? 'public, max-age=31536000, immutable' : ext === '.html' ? 'no-cache' : 'public, max-age=3600, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      ETag: tag,
    };
    if (SQUEEZE.has(ext)) headers.Vary = 'Accept-Encoding';
    if (unchanged(req, tag)) {
      res.writeHead(304, headers).end();
      return;
    }

    if (SQUEEZE.has(ext) && info.size > 860) {
      const how = encoding(req);
      if (how) {
        const body = await squeeze(file, tag, how);
        res.writeHead(200, { ...headers, 'Content-Encoding': how, 'Content-Length': body.length });
        res.end(req.method === 'HEAD' ? undefined : body);
        return;
      }
    }

    headers['Accept-Ranges'] = 'bytes';
    let start = 0;
    let end = info.size - 1;
    let status = 200;
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    if (m && (m[1] || m[2]) && info.size > 0) {
      if (m[1]) {
        start = Number(m[1]);
        if (m[2]) end = Math.min(end, Number(m[2]));
      } else start = Math.max(0, info.size - Number(m[2]));
      if (start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end();
        return;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
    }
    headers['Content-Length'] = info.size === 0 ? 0 : end - start + 1;
    res.writeHead(status, headers);
    if (req.method === 'HEAD' || info.size === 0) {
      res.end();
      return;
    }
    const s = createReadStream(file, { start, end });
    s.on('error', () => res.destroy());
    res.on('close', () => s.destroy());
    s.pipe(res);
  };
}

export function text(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(body);
}
