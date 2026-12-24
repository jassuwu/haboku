/**
 * The same game server for Cloudflare's free plan, where nothing listens on a port: `src/server`
 * is for a machine, this is for a Worker. The page and its files come straight from their edge;
 * every room lives in one Durable Object, so friends with the same code always meet.
 *
 * What the free plan counts is messages from players (20 make one request, 100,000 a day), not
 * what we send back. docs/DEPLOY.md says how far that goes.
 */
import { makeBot } from '../shared/bot/index.ts';
import { Writer } from '../shared/net/bytes.ts';
import { Hub } from '../shared/net/hub.ts';
import { MAX_CLIENT_MESSAGE, MsgPing, NUDGE } from '../shared/net/protocol.ts';
import { BUILD } from '../shared/net/version.ts';
import * as sim from '../shared/sim/index.ts';
import { household, sameSite } from '../server/caller.ts';
import { makeLoop } from '../server/loop.ts';
import { APP_ROUTE, CSP, renderShell, roomOf } from '../server/shell.ts';

// The little of Cloudflare's runtime we touch. Their full types clash with the browser's.
interface Fetcher {
  fetch(r: Request): Promise<Response>;
}
interface Env {
  /** dist/ */
  ASSETS: Fetcher;
  DESK: { idFromName(name: string): unknown; get(id: unknown, o?: { locationHint?: string }): Fetcher };
  /** Where the rooms live, one of Cloudflare's location hints. A new value starts a new desk there. */
  REGION: string;
  /** Host of the address people see, when something passes the page on to us (hosting/vercel). */
  HOME?: string;
}
type Socket = WebSocket & { accept(): void };
declare const WebSocketPair: new () => { 0: Socket; 1: Socket };

/** One object has one thread and 128 MB. Far more than a day's free messages can fill. */
const LIMITS = { rooms: 24, connections: 160 };
const HEARTBEAT_MS = 5000;

const plain = (status: number, body: string): Response =>
  new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
const json = (body: unknown): Response => Response.json(body, { headers: { 'Cache-Control': 'no-store' } });

/** Files are served before this runs. What is left: the page, /ws, /api and mistakes. */
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ws' || url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET') return plain(405, 'Only GET works here.');
      if (url.pathname === '/ws') {
        if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return plain(404, 'Not found.');
        const origin = req.headers.get('Origin');
        if (!sameSite({ headers: { host: url.host, 'x-forwarded-host': env.HOME ?? '', ...(origin === null ? {} : { origin }) } })) return plain(403, 'Forbidden.');
      }
      return env.DESK.get(env.DESK.idFromName('desk ' + env.REGION), { locationHint: env.REGION }).fetch(req);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, 'Only GET works here.');
    // Files that do not exist end up here too.
    if (!APP_ROUTE.test(url.pathname)) return plain(404, 'Not found.');
    const page = await env.ASSETS.fetch(new Request(new URL('/', url)));
    if (!page.ok) return plain(503, 'The page is missing. Try again in a minute.');
    // Anyone can send this header, so it only chooses between two addresses we already know.
    const home = env.HOME && req.headers.get('X-Forwarded-Host') === env.HOME ? 'https://' + env.HOME : url.origin;
    const socket = `<meta name="haboku-socket" content="${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}/ws" />`;
    const html = renderShell(await page.text(), home, roomOf(url.pathname)).replace('</head>', () => `  ${socket}\n  </head>`);
    return new Response(req.method === 'HEAD' ? null : html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        // The page differs by address and room, so nobody in between may keep a copy.
        'CDN-Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
        'Content-Security-Policy': CSP,
      },
    });
  },
};

interface Peer {
  ws: Socket;
  /** Heartbeats since anything arrived. */
  silent: number;
}

/** The front desk and all its rooms. Falls asleep, forgetting everything, once nobody is connected. */
export class Desk {
  private peers = new Map<number, Peer>();
  private nextPeer = 1;
  private heart: ReturnType<typeof setInterval> | null = null;
  private nudge = nudge();

  private hub = new Hub({
    sim,
    makeBot,
    build: BUILD,
    // Time stands still here while code runs and moves on with every message and timer, which is enough.
    now: () => performance.now(),
    // Tokens and room codes come from here, so it must not be guessable.
    random: () => {
      const [a, b] = crypto.getRandomValues(new Uint32Array(2)) as unknown as [number, number];
      return (a * 2 ** 16 + (b >>> 16)) / 2 ** 48;
    },
    send: (id, data) => {
      const p = this.peers.get(id);
      if (!p || p.ws.readyState !== 1) return false;
      try {
        p.ws.send(data);
        return true;
      } catch {
        return false;
      }
    },
    // Later, because the hub is still in the middle of a sentence about this peer.
    drop: (id) => queueMicrotask(() => this.hangUp(id)),
    limits: LIMITS,
    log: (m) => console.error(m),
  });

  private loop = makeLoop(() => {
    this.hub.tick();
    return this.hub.rooms.size > 0;
  });

  fetch(req: Request): Response {
    const path = new URL(req.url).pathname;
    // Written by Cloudflare, whatever the caller claims.
    const address = household(req.headers.get('CF-Connecting-IP') ?? 'local');
    if (path === '/ws') {
      const { 0: theirs, 1: ours } = new WebSocketPair();
      this.connect(ours, address);
      return new Response(null, { status: 101, webSocket: theirs } as ResponseInit);
    }
    if (path === '/api/health') return json({ ok: true, build: BUILD, rooms: this.hub.rooms.size, players: this.hub.players, connections: this.hub.connections });
    if (path === '/api/rooms/public') return json(this.hub.publicRooms());
    const room = /^\/api\/room\/([^/]+)$/.exec(path);
    if (!room) return plain(404, 'Not found.');
    const card = this.hub.look(room[1]!, address);
    return card === 'busy' ? plain(429, 'Too many questions. Wait a moment.') : card ? json(card) : plain(404, 'No such room.');
  }

  private connect(ws: Socket, address: string): void {
    const id = this.nextPeer++;
    const peer: Peer = { ws, silent: 0 };
    this.peers.set(id, peer);
    ws.binaryType = 'arraybuffer';
    ws.accept();
    ws.addEventListener('message', (e: MessageEvent<string | ArrayBuffer>) => {
      peer.silent = 0;
      const d = e.data;
      if ((typeof d === 'string' ? d.length : d.byteLength) > MAX_CLIENT_MESSAGE) return this.hangUp(id);
      try {
        this.hub.message(id, typeof d === 'string' ? d : new Uint8Array(d));
      } catch (err) {
        // One message nobody thought of must not end everybody's evening.
        console.error('hub:', err instanceof Error ? err.stack : String(err));
        this.hangUp(id);
      }
      if (this.hub.rooms.size && !this.loop.awake) this.loop.wake();
    });
    const gone = () => this.hangUp(id);
    ws.addEventListener('close', gone);
    ws.addEventListener('error', gone);
    this.heart ??= setInterval(() => this.beat(), HEARTBEAT_MS);
    this.hub.open(id, address);
  }

  /** From either end. Does not wait for a goodbye that may never come. */
  private hangUp(id: number): void {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    try {
      p.ws.close(1000);
    } catch {
      // Already closed.
    }
    this.hub.closed(id);
  }

  /** Catches laptops that closed their lid and phones that left the building: no goodbye ever comes. */
  private beat(): void {
    for (const [id, p] of this.peers) {
      if (++p.silent > 3) this.hangUp(id);
      else if (p.silent > 1) {
        try {
          p.ws.send(this.nudge);
        } catch {
          this.hangUp(id);
        }
      }
    }
    this.hub.sweep();
    if (this.peers.size || !this.heart) return;
    clearInterval(this.heart);
    this.heart = null;
  }
}

/** Workers cannot send a real ping, so ask in our own language. Any answer will do. */
function nudge(): Uint8Array<ArrayBuffer> {
  const w = new Writer().reset();
  w.u8(MsgPing);
  w.uv(NUDGE);
  return w.done();
}
