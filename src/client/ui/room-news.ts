/** What is going on behind the door of the room you were invited to. Asked over plain HTTP, before joining. */

/** 'gone': the server knows no such room. Elsewhere here, null means that nobody has answered yet. */
export type RoomNews = { host: string; players: number; max: number; playing: boolean } | 'gone';

export interface Invitation {
  head: string;
  note: string;
  open: 'yes' | 'full' | 'gone';
}

/** The words on the letter. Missing news reads as an ordinary invitation, never as a problem. */
export function askAbout(code: string, news: RoomNews | null): Invitation {
  if (news === 'gone') return { head: 'You came late', note: `Room ${code} has closed. Ask for a new link, or open your own.`, open: 'gone' };
  if (!news) return { head: 'You have been challenged', note: `Room ${code}`, open: 'yes' };
  const head = news.host ? `${news.host} has challenged you` : 'You have been challenged';
  if (news.players >= news.max) return { head, note: `Room ${code} is full. A place opens when somebody leaves.`, open: 'full' };
  if (news.playing) return { head, note: `Room ${code}. They have started, and there is a place for you.`, open: 'yes' };
  return { head, note: news.players > 1 ? `Room ${code}, ${news.players} of ${news.max} are in` : `Room ${code}`, open: 'yes' };
}

const EVERY_MS = 6000;

function parse(v: unknown): RoomNews | null {
  if (!v || typeof v !== 'object') return null;
  const { host, players, max, playing } = v as Record<string, unknown>;
  if (typeof players !== 'number' || typeof max !== 'number') return null;
  return { host: typeof host === 'string' ? host.trim().slice(0, 24) : '', players, max, playing: playing === true };
}

/** Asks now and every few seconds while `code()` names a room and somebody is looking. */
export function watchRoom(code: () => string, tell: (n: RoomNews | null) => void): { ask(): void; latest(code: string): RoomNews | null } {
  let last: RoomNews | null = null;
  let about = '';
  let timer = 0;
  let asking = false;

  async function ask() {
    const c = code();
    clearTimeout(timer);
    if (!c || asking) return;
    timer = window.setTimeout(ask, EVERY_MS);
    if (document.hidden) return;
    asking = true;
    try {
      const res = await fetch(`/api/room/${c}`, { signal: AbortSignal.timeout(4000), cache: 'no-store' });
      const said = res.status === 404 ? 'gone' : res.ok ? parse(await res.json()) : null;
      if (said) {
        last = said;
        about = c;
        if (code() === c) tell(said);
      }
    } catch {
      /* Offline, slow or an older server: the letter simply stays unsigned. */
    }
    asking = false;
  }
  document.addEventListener('visibilitychange', () => !document.hidden && void ask());
  return { ask: () => void ask(), latest: (c) => (c === about ? last : null) };
}
