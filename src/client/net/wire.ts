/** The thinnest possible seam around WebSocket, so tests can plug in a bad network. */
export interface Wire {
  send(data: string | Uint8Array<ArrayBuffer>): void;
  close(): void;
}
export interface WireHandlers {
  open(): void;
  message(data: string | Uint8Array): void;
  /** Once, whatever the reason, including never having opened. */
  close(): void;
}
export type Dial = (h: WireHandlers) => Wire;

export function webDial(url: string): Dial {
  return (h) => {
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    let closed = false;
    const end = () => {
      if (closed) return;
      closed = true;
      h.close();
    };
    ws.onopen = () => h.open();
    ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      if (!closed) h.message(typeof e.data === 'string' ? e.data : new Uint8Array(e.data));
    };
    ws.onclose = end;
    ws.onerror = end;
    return {
      send(d) {
        if (ws.readyState === WebSocket.OPEN) ws.send(d);
      },
      close() {
        ws.close();
        end();
      },
    };
  };
}

/**
 * A page that may be shown through somebody else's address names its server in a tag, because not
 * every go-between passes sockets on. Without one the server is the page's own address: in dev
 * Vite forwards it, in production the server is the page.
 */
export const defaultUrl = (): string =>
  document.querySelector<HTMLMetaElement>('meta[name="haboku-socket"]')?.content || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
