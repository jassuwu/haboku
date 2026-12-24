/** Entry point: `net`, the only thing the rest of the client imports. */
import { makeBot } from '../../shared/bot/index.ts';
import { parseCode } from '../../shared/net/code.ts';
import { cleanSettings } from '../../shared/net/protocol.ts';
import { BUILD } from '../../shared/net/version.ts';
import * as sim from '../../shared/sim/index.ts';
import type { Net } from './api.ts';
import { LocalSession } from './local.ts';
import { OnlineSession, type OnlineDeps } from './online.ts';
import { defaultUrl, webDial } from './wire.ts';

const SEAT = 'haboku.seat';

/** Per tab and gone with it, so a refresh finds its seat again but a second tab is a new player. */
function recall(code: string): string | undefined {
  try {
    const s = JSON.parse(sessionStorage.getItem(SEAT) ?? 'null') as { code: string; token: string } | null;
    return s?.code === code ? s.token : undefined;
  } catch {
    return undefined;
  }
}

const deps: OnlineDeps = {
  sim,
  build: BUILD,
  dial: (h) => webDial(defaultUrl())(h),
  now: () => performance.now(),
  later(ms, fn) {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  },
  remember(seat) {
    try {
      if (seat) sessionStorage.setItem(SEAT, JSON.stringify(seat));
      else sessionStorage.removeItem(SEAT);
    } catch {
      // Private mode. A refresh will take a new seat, nothing worse.
    }
  },
};

let current: OnlineSession | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) current?.release();
  });
}

async function open(hello: ConstructorParameters<typeof OnlineSession>[1]): Promise<OnlineSession> {
  const s = new OnlineSession(deps, hello);
  await s.connect();
  current = s;
  return s;
}

export const net: Net = {
  create: (profile, settings) => open({ mode: 'create', profile, settings: cleanSettings(settings) }),
  async join(profile, raw) {
    const code = parseCode(raw);
    if (!code) throw new Error('Room codes are four letters, like KXRT. Check yours and try again.');
    const token = recall(code);
    return open({ mode: 'join', profile, code, ...(token ? { token } : {}) });
  },
  quick: (profile) => open({ mode: 'quick', profile }),
  local: (o) => new LocalSession({ sim, makeBot, now: () => performance.now() }, o),
};
