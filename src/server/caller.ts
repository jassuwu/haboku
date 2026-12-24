/** Who is on the other end of a request, as far as it can be believed. */
import type { IncomingMessage } from 'node:http';

export type Proxy = 'fly' | 'forwarded';

const LOOPBACK = /^(::1|127\.|::ffff:127\.)/;

/**
 * Who is calling, for limits. A header is only as honest as whoever wrote it, so believe just
 * the one that the proxy in front of us is known to overwrite.
 */
export function addressOf(req: IncomingMessage, proxy: Proxy | undefined): string {
  const direct = req.socket.remoteAddress ?? '?';
  const h = (name: string) => {
    const v = req.headers[name];
    // Proxies append, so the last entry is the one our own proxy saw.
    return (Array.isArray(v) ? v.join(',') : (v ?? '')).split(',').at(-1)!.trim().slice(0, 64);
  };
  if (proxy === 'fly') return household(h('fly-client-ip') || direct);
  if (proxy === 'forwarded') return household(h('x-forwarded-for') || direct);
  // Something on this very machine is relaying: a cloudflared tunnel, or Vite in development.
  if (LOOPBACK.test(direct)) return household(h('cf-connecting-ip') || h('x-forwarded-for') || direct);
  return household(direct);
}

/** One IPv6 customer owns at least a /64, so counting single addresses there counts nothing. */
export function household(a: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(a);
  if (v4) return v4[1]!;
  if (!a.includes(':')) return a;
  const [head = '', tail] = a.split('::');
  const front = head.split(':').filter(Boolean);
  const back = tail?.split(':').filter(Boolean) ?? [];
  const all = tail === undefined ? front : [...front, ...Array<string>(Math.max(0, 8 - front.length - back.length)).fill('0'), ...back];
  return all.slice(0, 4).map((x) => (parseInt(x, 16) || 0).toString(16)).join(':') + '::/64';
}

const bare = (host: string) => host.toLowerCase().replace(/:(80|443)$/, '');

/**
 * Browsers always say which page opens a socket. Any other site's page is refused: it would play
 * from its visitors' addresses, past every per-address limit, or reach a laptop's localhost.
 * Programs send no Origin and gain nothing by lying about it. A proxy that changes Host passes the
 * original on as X-Forwarded-Host, which no web page can set.
 */
export function sameSite(req: Pick<IncomingMessage, 'headers'>): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    const page = bare(new URL(origin).host);
    return [req.headers.host ?? '', ...String(req.headers['x-forwarded-host'] ?? '').split(',')].some((h) => bare(h.trim()) === page);
  } catch {
    return false;
  }
}
