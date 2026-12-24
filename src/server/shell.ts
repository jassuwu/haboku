/** Fills in the app shell's link-preview tags, which chat apps only accept with absolute addresses. */
import type { IncomingMessage } from 'node:http';
import { isRude, parseCode } from '../shared/net/code.ts';

/**
 * Names are only ever written as text. This is for the day somebody forgets. Older Safari does not
 * count a WebSocket to our own address as 'self', hence the bare schemes.
 */
export const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' data: blob:",
  "connect-src 'self' ws: wss: data: blob:", "worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'",
].join('; ');

/** Links people share. The client reads the code from the URL itself. */
export const APP_ROUTE = /^\/(?:r\/[^/]*\/?)?$/;

/** A hostname, IPv4 or bracketed IPv6, with an optional port. Nothing that could end an attribute. */
const HOST = /^(?:[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?|\[[0-9a-f:.]{2,45}\])(?::\d{1,5})?$/i;

/** Where this request thinks we live, or null if its headers are not to be repeated. */
export function originOf(req: Pick<IncomingMessage, 'headers'>): string | null {
  const host = req.headers.host ?? '';
  if (!HOST.test(host)) return null;
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]!.trim().toLowerCase();
  try {
    return new URL(`${proto === 'https' ? 'https' : 'http'}://${host}`).origin;
  } catch {
    return null;
  }
}

/** The room a path invites to, or null. Says nothing about whether it exists. */
export function roomOf(path: string): string | null {
  const raw = /^\/r\/([^/]+)\/?$/.exec(path)?.[1];
  const code = raw ? parseCode(raw) : null;
  return code && !isRude(code) ? code : null;
}

const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const tagFor = (property: string): RegExp => new RegExp(`<meta\\b[^>]*\\bproperty="${property}"[^>]*>`);

function setMeta(html: string, property: string, value: string): string {
  const tag = `<meta property="${property}" content="${escape(value)}" />`;
  const re = tagFor(property);
  // Replacer functions: a plain string would give "$" in the value a meaning.
  return re.test(html) ? html.replace(re, () => tag) : html.replace('</head>', () => `  ${tag}\n  </head>`);
}

export function renderShell(html: string, origin: string | null, code: string | null): string {
  if (code) {
    html = setMeta(html, 'og:title', `Room ${code} · Haboku 破墨`);
    html = setMeta(html, 'og:description', 'You have been challenged. Open the link to join the fight.');
  }
  if (origin) {
    html = setMeta(html, 'og:url', origin + (code ? `/r/${code}` : '/'));
    const image = /\bcontent="(\/[^"]*)"/.exec(tagFor('og:image').exec(html)?.[0] ?? '')?.[1];
    if (image) html = setMeta(html, 'og:image', origin + image);
  }
  return html;
}
