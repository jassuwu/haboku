import { describe, expect, it } from 'vitest';
import { CODE_LETTERS, isRude, makeCode, parseCode } from '../src/shared/net/code.ts';
import { cleanProfile } from '../src/shared/net/names.ts';
import { Hub } from '../src/shared/net/hub.ts';
import { PROTOCOL, type ServerMsg } from '../src/shared/net/protocol.ts';
import { HOLD_MS, Room } from '../src/shared/net/room.ts';
import { makeRng } from '../src/shared/rng.ts';
import { Phase, type RoomInfo } from '../src/shared/types.ts';
import { fakeBot, fakeSim } from './net.fake.ts';

/** A hub with hand-cranked time and mailboxes instead of sockets. */
function desk(limits = {}) {
  let t = 0;
  const mail = new Map<number, ServerMsg[]>();
  const binary = new Map<number, number>();
  const gone = new Set<number>();
  const hub = new Hub({
    sim: fakeSim, makeBot: fakeBot, build: 'b', now: () => t, random: makeRng(42), limits,
    send(p, d) {
      if (typeof d === 'string') mail.get(p)!.push(JSON.parse(d) as ServerMsg);
      else binary.set(p, (binary.get(p) ?? 0) + 1);
      return true;
    },
    drop: (p) => void gone.add(p),
  });
  let next = 1;
  const api = {
    hub, mail, gone, binary,
    get t() {
      return t;
    },
    open(address = 'a') {
      const p = next++;
      mail.set(p, []);
      hub.open(p, address);
      return p;
    },
    say: (p: number, m: object) => hub.message(p, JSON.stringify(m)),
    hello(mode: string, o: object = {}, address = 'a') {
      const p = api.open(address);
      api.say(p, { t: 'hello', v: PROTOCOL, build: 'b', mode, profile: { name: 'N' + p, seal: 1 }, ...o });
      return p;
    },
    last: <T extends ServerMsg['t']>(p: number, kind: T) => mail.get(p)!.filter((m) => m.t === kind).at(-1) as Extract<ServerMsg, { t: T }> | undefined,
    error: (p: number) => api.last(p, 'error')?.code,
    welcome: (p: number) => api.last(p, 'welcome')!,
    room: (): Room => [...hub.rooms.values()][0]!,
    info: (): RoomInfo => api.room().info(),
    run(ms: number) {
      for (const end = t + ms; t < end; t += 1000 / 60) hub.tick();
    },
  };
  return api;
}

describe('codes and names', () => {
  it('makes readable, clean, unique codes', () => {
    const rng = makeRng(1);
    const seen = new Set<string>();
    for (let i = 0; i < 20_000; i++) {
      const c = makeCode(rng, (x) => seen.has(x));
      expect(c).toMatch(new RegExp(`^[${CODE_LETTERS}]{4}$`));
      expect(isRude(c)).toBe(false);
      expect(seen.has(c)).toBe(false);
      seen.add(c);
    }
    expect(CODE_LETTERS).not.toMatch(/[AEIOUY01]/);
  }, 30_000);
  it('parses what people paste', () => {
    for (const s of ['kxrt', ' KX-RT ', 'https://haboku.fly.dev/r/kxrt', 'K X R T']) expect(parseCode(s)).toBe('KXRT');
    for (const s of ['', 'KXR', 'KXRTT', 'KXAO', 5, null, 'x'.repeat(500)]) expect(parseCode(s)).toBeNull();
  });
  it('cleans names', () => {
    expect(cleanProfile({ name: '  a\u202e\u0000b \n c ', seal: 3 })).toEqual({ name: 'ab c', seal: 3 });
    expect(cleanProfile({ name: '墨'.repeat(50), seal: 999 })).toEqual({ name: '墨'.repeat(14), seal: 0 });
    expect(cleanProfile({ name: '\u200b', seal: 1.5 })).toEqual({ name: 'Nobody', seal: 0 });
    expect(cleanProfile(null).name).toBe('Nobody');
    expect([...cleanProfile({ name: 'z' + '\u0301'.repeat(40) }).name].length).toBeLessThan(5);
  });
});

describe('rooms', () => {
  it('create, join by code, host starts, match runs', () => {
    const d = desk();
    const a = d.hello('create');
    const code = d.welcome(a).room.code;
    const b = d.hello('join', { code: code.toLowerCase() });
    expect(d.welcome(b).slot).toBe(1);
    d.say(b, { t: 'start' });
    d.run(100);
    expect(d.room().world.phase).toBe(Phase.Lobby); // guests cannot start
    d.say(a, { t: 'start' });
    d.run(1000);
    expect(d.room().world.phase).toBe(Phase.Fight);
    expect(d.binary.get(b)).toBeGreaterThan(25);
  });

  it('refuses the unknown, the outdated, the seventh and the confused', () => {
    const d = desk();
    expect(d.error(d.hello('join', { code: 'KXRT' }))).toBe('noroom');
    expect(d.error(d.hello('create', { v: PROTOCOL + 1 }))).toBe('version');
    expect(d.error(d.hello('create', { build: 'old' }))).toBe('version');
    expect(d.error(d.hello('dance'))).toBe('bad');
    const a = d.hello('create');
    const code = d.welcome(a).room.code;
    for (let i = 0; i < 5; i++) expect(d.error(d.hello('join', { code }))).toBeUndefined();
    const late = d.hello('join', { code });
    expect(d.error(late)).toBe('full');
    expect(d.gone.has(late)).toBe(true);
    const junk = d.open();
    d.hub.message(junk, '{nope');
    expect(d.error(junk)).toBe('bad');
  });

  it('makes a bot give up its seat for a person', () => {
    const d = desk();
    const a = d.hello('create');
    for (let i = 0; i < 9; i++) d.say(a, { t: 'bot', skill: 1 });
    expect(d.info().members).toHaveLength(6);
    const b = d.hello('join', { code: d.welcome(a).room.code });
    expect(d.welcome(b).slot).toBeGreaterThan(0);
    expect(d.info().members.filter((m) => m.bot)).toHaveLength(4);
  });

  it('holds a dropped seat, gives it back by token, and frees it after the grace period', () => {
    const d = desk();
    const a = d.hello('create');
    const { code } = d.welcome(a).room;
    const b = d.hello('join', { code });
    const { token, slot } = d.welcome(b);
    d.say(a, { t: 'start' });
    d.run(500);
    d.hub.closed(b);
    d.run(HOLD_MS - 2000);
    expect(d.info().members[1]).toMatchObject({ slot, connected: false });
    const b2 = d.hello('join', { code, token });
    expect(d.welcome(b2)).toMatchObject({ slot, token });
    expect(d.info().members[1]!.connected).toBe(true);
    d.hub.closed(b2);
    d.run(HOLD_MS + 200);
    expect(d.info().members).toHaveLength(1);
    // Alone again: back to the lobby.
    expect(d.room().world.phase).toBe(Phase.Lobby);
  });

  it('lets a second tab take over, and tells the first', () => {
    const d = desk();
    const a = d.hello('create');
    const { code } = d.welcome(a).room;
    const { token } = d.welcome(a);
    const a2 = d.hello('join', { code, token });
    expect(d.error(a)).toBe('replaced');
    expect(d.gone.has(a)).toBe(true);
    d.hub.closed(a); // the old socket finally closing must not hurt the new one
    d.run(200);
    expect(d.info().members).toEqual([expect.objectContaining({ connected: true, slot: 0 })]);
    expect(d.welcome(a2).slot).toBe(0);
  });

  it('moves the host on, at once when they leave and after a moment when they drop', () => {
    const d = desk();
    const a = d.hello('create');
    const { code } = d.welcome(a).room;
    const b = d.hello('join', { code });
    d.hello('join', { code });
    d.say(a, { t: 'leave' });
    expect(d.info().host).toBe(d.welcome(b).slot);
    d.hub.closed(b);
    d.run(1000);
    expect(d.info().host).toBe(1);
    d.run(6000);
    expect(d.info().host).toBe(2);
  });

  it('collects rooms nobody comes back to', () => {
    const d = desk();
    const a = d.hello('create');
    d.run(100);
    d.hub.closed(a);
    d.run(HOLD_MS - 1000);
    expect(d.hub.rooms.size).toBe(1);
    d.run(2000);
    expect(d.hub.rooms.size).toBe(0);
  });

  it('kicks, host only, and a kicked token is worthless', () => {
    const d = desk();
    const a = d.hello('create');
    const { code } = d.welcome(a).room;
    const b = d.hello('join', { code });
    const { token } = d.welcome(b);
    d.say(b, { t: 'kick', slot: 0 });
    expect(d.info().members).toHaveLength(2);
    d.say(a, { t: 'kick', slot: 1 });
    expect(d.error(b)).toBe('kicked');
    expect(d.info().members).toHaveLength(1);
    const again = d.hello('join', { code, token });
    expect(d.welcome(again).token).not.toBe(token);
  });

  it('keeps kicked strangers out of public rooms', () => {
    const d = desk();
    d.hello('quick', {}, 'host');
    const b = d.hello('quick', {}, 'pest');
    d.say(1, { t: 'kick', slot: 1 });
    expect(d.error(b)).toBe('kicked');
    expect(d.error(d.hello('join', { code: d.info().code }, 'pest'))).toBe('kicked');
  });

  it('starts public rooms by itself, with bots so nobody waits alone', () => {
    const d = desk();
    const a = d.hello('quick');
    d.run(1000);
    expect(d.info().startsIn).toBeGreaterThan(10);
    d.run(10_000);
    expect(d.info().members).toHaveLength(1);
    d.run(1500);
    expect(d.info().members).toHaveLength(4);
    expect(d.info().members[1]).toMatchObject({ bot: true, skill: 0 });
    d.run(3500);
    expect(d.room().world.phase).not.toBe(Phase.Lobby);
    // Latecomers join the running match and displace a bot.
    const b = d.hello('quick');
    expect(d.welcome(b).room.code).toBe(d.welcome(a).room.code);
    expect(d.info().members).toHaveLength(4);
    expect(d.room().world.players[d.welcome(b).slot]).toMatchObject({ active: 1, alive: 0 });
  });

  it('starts when everyone is ready, and calls it off when someone is not', () => {
    const d = desk();
    const a = d.hello('create');
    const b = d.hello('join', { code: d.welcome(a).room.code });
    d.say(a, { t: 'ready', v: true });
    d.run(5000);
    expect(d.info().startsIn).toBeUndefined();
    d.say(b, { t: 'ready', v: true });
    d.run(1000);
    expect(d.info().startsIn).toBe(2);
    d.say(b, { t: 'ready', v: false });
    d.run(5000);
    expect(d.room().world.phase).toBe(Phase.Lobby);
    d.say(b, { t: 'ready', v: true });
    d.run(3500);
    expect(d.room().world.phase).not.toBe(Phase.Lobby);
  });

  it('fills public rooms with an Easy bot first and never a Hard one', () => {
    const d = desk();
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const a = d.hello('quick', {}, 'q' + i);
      d.run(13_000);
      const skills = d.info().members.filter((m) => m.bot).map((m) => m.skill);
      expect(skills).toHaveLength(3);
      expect(skills[0]).toBe(0);
      skills.forEach((s) => seen.add(s));
      d.say(a, { t: 'leave' });
      d.run(50);
      expect(d.hub.rooms.size).toBe(0);
    }
    expect([...seen].sort()).toEqual([0, 1]);
    // A host too impatient for the countdown gets the same courtesy.
    const b = d.hello('quick', {}, 'b');
    d.say(b, { t: 'start' });
    expect(d.info().members.map((m) => m.skill)).toEqual([0, 0]);
    expect(d.room().world.phase).toBe(Phase.Intro);
  });

  it('a rematch is a new match with the same people, on the current settings', () => {
    const d = desk();
    const a = d.hello('create', { settings: { target: 3 } });
    const b = d.hello('join', { code: d.welcome(a).room.code });
    d.say(a, { t: 'bot', skill: 2 });
    d.say(a, { t: 'start' });
    d.run(300);
    const w = d.room().world;
    const before = d.info().members.map((m) => [m.slot, m.name, m.skill]);
    const over = () => {
      w.phase = Phase.MatchEnd;
      w.round = 7;
      w.players[0]!.wins = 3;
      w.players[1]!.alive = 0;
    };
    over();
    d.say(a, { t: 'settings', s: { target: 5 } });
    d.say(b, { t: 'start' });
    expect(w.phase).toBe(Phase.MatchEnd); // the host decides
    d.say(a, { t: 'start' });
    expect(w).toMatchObject({ phase: Phase.Intro, round: 1, target: 5 });
    expect(w.players.slice(0, 3).map((p) => [p.alive, p.wins])).toEqual([[1, 0], [1, 0], [1, 0]]);
    expect(d.info().members.map((m) => [m.slot, m.name, m.skill])).toEqual(before);
    d.run(1000);
    expect(w.phase).toBe(Phase.Fight);

    // Everyone voting for one works too.
    over();
    d.run(100);
    d.say(a, { t: 'ready', v: true });
    d.run(100);
    expect(w.phase).toBe(Phase.MatchEnd);
    d.say(b, { t: 'ready', v: true });
    d.run(100);
    expect(w).toMatchObject({ phase: Phase.Intro, round: 1 });
    expect(d.info().members.map((m) => m.ready)).toEqual([false, false, true]);

    // Nobody asked: back to the lobby after a while, as before.
    over();
    d.run(121_000);
    expect(w.phase).toBe(Phase.Lobby);
  });

  it('a rematch without an opponent is a lobby', () => {
    const d = desk();
    const a = d.hello('create');
    const b = d.hello('join', { code: d.welcome(a).room.code });
    d.say(a, { t: 'start' });
    d.run(300);
    const w = d.room().world;
    d.hub.closed(b);
    w.phase = Phase.MatchEnd;
    d.say(a, { t: 'start' });
    d.run(100);
    expect(w.phase).toBe(Phase.Lobby);
    expect(d.info().members).toHaveLength(2); // their seat is still held, and no bot was invited
  });

  it('describes a room to whoever has the code, and nothing more', () => {
    const d = desk();
    const a = d.hello('create', { profile: { name: 'Aki', seal: 2 } });
    const { code } = d.welcome(a).room;
    d.hello('join', { code });
    d.say(a, { t: 'bot', skill: 1 });
    expect(d.hub.look(code.toLowerCase(), 'x')).toEqual({ host: 'Aki', players: 2, max: 6, playing: false });
    d.say(a, { t: 'start' });
    d.run(1000);
    expect(d.hub.look(code, 'x')).toMatchObject({ playing: true });
    d.room().world.phase = Phase.MatchEnd;
    expect(d.hub.look(code, 'x')).toMatchObject({ playing: false });
    for (const c of ['ZZZZ', 'nope', '', '%00', 'x'.repeat(500)]) expect(d.hub.look(c, 'x')).toBeNull();
    // Guessing codes runs dry, for that address only, and joining is not held against anyone.
    let n = 0;
    while (d.hub.look('ZZZZ', 'x') !== 'busy') n++;
    expect(n).toBeLessThan(30);
    expect(d.hub.look(code, 'x')).toBe('busy');
    expect(d.hub.look(code, 'y')).toMatchObject({ host: 'Aki' });
    expect(d.error(d.hello('join', { code }, 'x'))).toBeUndefined();
    d.run(3000);
    expect(d.hub.look(code, 'x')).toMatchObject({ players: 3 });
  });

  it('takes settings from the host, cleaned, and plays by them', () => {
    const d = desk();
    const a = d.hello('create', { settings: { target: 3, isPublic: 'yes' } });
    d.hello('join', { code: d.welcome(a).room.code });
    d.say(a, { t: 'settings', s: { target: 4 } });
    d.say(a, { t: 'settings', s: { target: 10, isPublic: null } });
    expect(d.info().settings).toEqual({ target: 10, isPublic: false });
    d.say(a, { t: 'start' });
    expect(d.room().world.target).toBe(10);
  });

  it('limits emotes and shrugs at nonsense', () => {
    const d = desk();
    const a = d.hello('create');
    const b = d.hello('join', { code: d.welcome(a).room.code });
    for (let i = 0; i < 12; i++) d.say(a, { t: 'emote', n: i % 4 });
    expect(d.mail.get(b)!.filter((m) => m.t === 'emote')).toHaveLength(3);
    d.run(2000);
    for (const m of [{ t: 'emote', n: 99 }, { t: 'emote', n: '1' }, { t: 'kick' }, { t: 'bot', skill: NaN }, { t: 'settings' }, { t: 'zzz' }, {}]) d.say(a, m);
    expect(d.error(a)).toBeUndefined();
    expect(d.info().members).toHaveLength(2);
  });

  it('hangs up on floods and on malformed binary', () => {
    const d = desk();
    const a = d.hello('create');
    for (let i = 0; i < 200; i++) d.say(a, { t: 'ready', v: true });
    expect(d.error(a)).toBe('bad');
    const b = d.hello('create', {}, 'b');
    d.hub.message(b, new Uint8Array([1, 5, 9]));
    expect(d.error(b)).toBe('bad');
    const c = d.hello('create', {}, 'c');
    for (let i = 0; i < 1200; i++) d.hub.message(c, new Uint8Array([2, 1, 1]));
    expect(d.error(c)).toBe('bad');
  });

  it('frees the seat and the room of someone it hung up on', () => {
    const d = desk();
    const a = d.hello('create');
    const b = d.hello('join', { code: d.welcome(a).room.code });
    d.hub.message(b, new Uint8Array([1, 5, 9]));
    d.hub.closed(b);
    expect(d.error(b)).toBe('bad');
    expect(d.info().members.map((m) => m.name)).toEqual(['N' + a]);
    for (let i = 0; i < 200; i++) d.say(a, { t: 'ready', v: true });
    d.hub.closed(a);
    d.run(2 * HOLD_MS + 120_000);
    expect([d.hub.rooms.size, d.hub.players, d.hub.connections]).toEqual([0, 0, 0]);
  });

  it('takes nothing binary before a seat, and not endless pings', () => {
    const d = desk();
    const a = d.open();
    d.hub.message(a, new Uint8Array([2, 1, 1]));
    expect(d.error(a)).toBe('bad');
    const b = d.hello('create');
    for (let i = 0; i < 1200; i++) d.hub.noise(b);
    expect(d.error(b)).toBe('bad');
  });

  it('caps rooms and connections per address', () => {
    const d = desk({ perAddress: 3, rooms: 4 });
    const peers = [0, 1, 2, 3].map(() => d.open('one'));
    expect(peers.map((p) => d.error(p))).toEqual([undefined, undefined, undefined, 'busy']);
    for (let i = 0; i < 4; i++) expect(d.error(d.hello('create', {}, 'x' + i))).toBeUndefined();
    expect(d.error(d.hello('create', {}, 'y'))).toBe('busy');
  });

  it('survives a room that crashes', () => {
    const d = desk();
    const a = d.hello('create', {}, 'a');
    const b = d.hello('create', {}, 'b');
    const [ra] = [...d.hub.rooms.values()];
    (ra!.world as { players: unknown }).players = null;
    d.run(100);
    expect(d.error(a)).toBe('bad');
    expect(d.error(b)).toBeUndefined();
    expect(d.hub.rooms.size).toBe(1);
  });
});
