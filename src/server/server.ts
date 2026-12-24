/** Sockets and HTTP around the Hub. Takes the game as an argument so tests can run a tiny one. */
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import { resolve } from 'node:path';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { Hub, type HubDeps, type Limits } from '../shared/net/hub.ts';
import { makeBucket, take, type Bucket } from '../shared/net/limits.ts';
import { MAX_CLIENT_MESSAGE } from '../shared/net/protocol.ts';
import { withLimits } from './bun.ts';
import { addressOf, sameSite, type Proxy } from './caller.ts';
import { makeLoop } from './loop.ts';
import { makeStatic, text } from './static.ts';

export interface ServerOpts {
  sim: HubDeps['sim'];
  makeBot: HubDeps['makeBot'];
  build: string;
  /** 0 picks a free one. */
  port: number;
  host?: string;
  /** Directory of the built client. */
  root: string;
  /** What stands in front: decides which header names the real caller. */
  proxy?: Proxy;
  limits?: Partial<Limits>;
  /** Plain requests one address may make at once, before it has to slow down. */
  httpBurst?: number;
  log?(m: string): void;
}

export interface Server {
  readonly port: number;
  readonly hub: Hub;
  stop(): Promise<void>;
}

/** A snapshot is stale once the next one exists, so a clogged socket skips instead of queueing. */
const CLOGGED_BYTES = 48 * 1024;
/** Beyond this the peer is not reading at all. */
const HOPELESS_BYTES = 1024 * 1024;
const HEARTBEAT_MS = 5000;
/** Nobody posts anything here. */
const MAX_BODY = 1024;
/** Plain requests per address. A page and all its sounds is about a hundred; a whole party may share a router. */
const HTTP_RATE = 100;
const HTTP_BURST = 1500;
/** Share of the machine above which no new rooms open, so the ones already playing stay smooth. */
const FULL = 0.8;

interface Peer {
  ws: WebSocket;
  /** Heartbeats since anything arrived. */
  silent: number;
}

export async function startServer(o: ServerOpts): Promise<Server> {
  const startedAt = Date.now();
  const serve = makeStatic(resolve(o.root));
  const peers = new Map<number, Peer>();
  const visitors = new Map<string, Bucket>();
  let nextPeer = 1;

  const hub = new Hub({
    sim: o.sim,
    makeBot: o.makeBot,
    build: o.build,
    now: () => performance.now(),
    // Tokens and room codes come from here, so it must not be guessable.
    random: () => randomBytes(6).readUIntBE(0, 6) / 2 ** 48,
    send(id, data) {
      const p = peers.get(id);
      if (!p || p.ws.readyState !== 1) return false;
      const queued = p.ws.bufferedAmount;
      if (queued > HOPELESS_BYTES) {
        p.ws.terminate();
        return false;
      }
      if (typeof data !== 'string' && queued > CLOGGED_BYTES) return false;
      p.ws.send(data);
      return true;
    },
    drop(id) {
      const p = peers.get(id);
      if (!p) return;
      p.ws.close(1000);
      // Do not wait forever for a polite goodbye.
      setTimeout(() => p.ws.terminate(), 2000).unref?.();
    },
    full: () => loop.load > FULL,
    ...(o.limits ? { limits: o.limits } : {}),
    ...(o.log ? { log: o.log } : {}),
  });
  const loop = makeLoop(() => {
    hub.tick();
    return hub.rooms.size > 0;
  });

  const http = createServer((req, res) => {
    // Whatever is attached to it, nobody will read it.
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', Connection: 'close' }).end(() => req.destroy());
      return;
    }
    if (!welcome(addressOf(req, o.proxy))) {
      res.writeHead(429, { 'Retry-After': '10', 'Content-Type': 'text/plain; charset=utf-8' }).end('Too many requests. Wait a few seconds.');
      return;
    }
    let path: string;
    try {
      path = new URL(req.url ?? '/', 'http://x').pathname;
    } catch {
      return text(res, 400, 'Bad address.');
    }
    if (path === '/api/health') {
      return json(res, {
        ok: true,
        build: o.build,
        uptime: Math.round((Date.now() - startedAt) / 1000),
        rooms: hub.rooms.size,
        players: hub.players,
        connections: hub.connections,
        load: Number(loop.load.toFixed(4)),
        memory: Math.round(process.memoryUsage().rss / 1048576),
      });
    }
    if (path === '/api/rooms/public') return json(res, hub.publicRooms());
    const room = /^\/api\/room\/([^/]+)$/.exec(path);
    if (room) {
      const card = hub.look(room[1]!, addressOf(req, o.proxy));
      return card === 'busy' ? text(res, 429, 'Too many questions. Wait a moment.') : card ? json(res, card) : text(res, 404, 'No such room.');
    }
    if (path.startsWith('/api/') || path === '/ws') return text(res, 404, 'Not found.');
    serve(req, res, path).catch((err: unknown) => {
      o.log?.(`static ${path}: ${String(err)}`);
      if (!res.headersSent) text(res, 500, 'Something went wrong.');
      else res.destroy();
    });
  });

  // Someone who drips a request in byte by byte does not get to keep the line.
  http.headersTimeout = 10_000;
  http.requestTimeout = 15_000;
  http.keepAliveTimeout = 10_000;
  http.maxHeadersCount = 80;
  http.maxConnections = 4000;

  function welcome(who: string): boolean {
    const now = performance.now();
    let b = visitors.get(who);
    if (!b) visitors.set(who, (b = makeBucket(HTTP_RATE, o.httpBurst ?? HTTP_BURST, now)));
    return take(b, now);
  }

  // No compression: snapshots are small, dense and must not wait for a deflate context.
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_MESSAGE, maxFragments: 16, perMessageDeflate: false, clientTracking: false });
  http.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    if (!/^\/ws\/?(\?|$)/.test(req.url ?? '')) {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }
    if (!sameSite(req)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, req));
  });

  /** One message nobody thought of must not end everybody's evening. */
  function safely(f: () => void): boolean {
    try {
      f();
      return true;
    } catch (err) {
      o.log?.(`hub: ${err instanceof Error ? err.stack : String(err)}`);
      return false;
    }
  }

  function connect(ws: WebSocket, req: IncomingMessage) {
    const id = nextPeer++;
    const peer: Peer = { ws, silent: 0 };
    peers.set(id, peer);
    ws.binaryType = 'nodebuffer';
    ws.on('message', (data: RawData, binary: boolean) => {
      peer.silent = 0;
      const b = bytes(data);
      if (b.length > MAX_CLIENT_MESSAGE) return ws.terminate();
      if (!safely(() => hub.message(id, binary ? b : b.toString()))) ws.terminate();
      if (hub.rooms.size && !loop.awake) loop.wake();
    });
    // Browsers cannot ping, so this is a program, and each one costs us an answer.
    ws.on('ping', () => hub.noise(id));
    ws.on('pong', () => (peer.silent = 0));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      peers.delete(id);
      safely(() => hub.closed(id));
    });
    hub.open(id, addressOf(req, o.proxy));
  }

  // Catches laptops that closed their lid and phones that left the building: no FIN ever comes.
  const heart = setInterval(() => {
    for (const p of peers.values()) {
      if (++p.silent > 3) p.ws.terminate();
      else if (p.silent > 1 && p.ws.readyState === 1) p.ws.ping();
    }
    hub.sweep();
    const now = performance.now();
    for (const [who, b] of visitors) if (now - b.at > 60_000) visitors.delete(who);
  }, HEARTBEAT_MS);

  await new Promise<void>((ok, fail) => {
    http.once('error', fail);
    withLimits(MAX_CLIENT_MESSAGE, MAX_BODY, () => http.listen(o.port, o.host ?? '0.0.0.0', () => ok()));
  });
  const at = http.address();

  return {
    port: typeof at === 'object' && at ? at.port : o.port,
    hub,
    async stop() {
      clearInterval(heart);
      hub.closeAll();
      loop.stop();
      await new Promise((r) => setTimeout(r, 100));
      for (const p of peers.values()) p.ws.terminate();
      http.closeAllConnections?.();
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}

function bytes(d: RawData): Buffer {
  return Buffer.isBuffer(d) ? d : Array.isArray(d) ? Buffer.concat(d) : Buffer.from(d);
}

function json(res: import('node:http').ServerResponse, body: unknown): void {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
}
