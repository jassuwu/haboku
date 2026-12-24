/**
 * Bun swaps the `ws` package for its own, which quietly ignores `maxPayload` and accepts 16 MB
 * messages, and its node:http lets a request body run forever. Both limits exist one level down,
 * in Bun.serve, but nothing passes them on. So hold the door while node:http calls it.
 */
type Serve = (o: Record<string, unknown>) => unknown;

export function withLimits(maxMessage: number, maxBody: number, listen: () => void): void {
  const bun = (globalThis as { Bun?: { serve: Serve } }).Bun;
  if (!bun) return listen();
  const serve = bun.serve;
  try {
    bun.serve = (o) => serve({ ...o, maxRequestBodySize: maxBody, ...(o.websocket ? { websocket: { ...(o.websocket as object), maxPayloadLength: maxMessage } } : {}) });
  } catch {
    // Some later Bun may freeze it. Messages are measured again when they arrive.
  }
  try {
    listen();
  } finally {
    try {
      bun.serve = serve;
    } catch {
      /* as above */
    }
  }
}
