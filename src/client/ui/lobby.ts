/** The waiting room: a slim strip beside a stage you can already fight on. */
import { MAX_PLAYERS } from '../../shared/constants.ts';
import { SEALS } from '../../shared/identity.ts';
import type { Member, RoomInfo } from '../../shared/types.ts';
import type { UIActions } from './api.ts';
import { attr, h, pigment, seal, show, tate, text, type Buttons, type SealEl } from './dom.ts';
import { isTouch } from './store.ts';

export interface Lobby {
  el: HTMLElement;
  room(r: RoomInfo, me: number): void;
  /** Ready up, or start as host: whatever the red seal does. */
  primary(): void;
  focus(): void;
}

interface Row {
  el: HTMLElement;
  seal: SealEl;
  name: HTMLElement;
  note: HTMLElement;
  ping: HTMLElement;
  kick: HTMLElement;
  add: HTMLElement;
}

const SKILLS = ['easy', 'normal', 'hard'];

export const list = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** What everybody is waiting for. */
export function waitingFor(r: RoomInfo, me: number): string {
  const host = r.members.find((m) => m.slot === r.host);
  const mine = r.members.find((m) => m.slot === me);
  const late = r.members.filter((m) => !m.bot && m.slot !== r.host && m.connected && !m.ready);
  const n = r.startsIn;
  // The number itself is written large beside these words.
  if (n !== undefined) return n <= 0 ? 'Here we go.' : n <= 3 ? 'Get ready.' : r.settings.isPublic ? 'Starting soon. Others may still drop in.' : 'Starting soon.';
  if (r.members.length < 2) return r.code ? 'It takes two. Send the link to a friend, or add a bot.' : 'It takes two. Add a bot.';
  if (mine && me !== r.host && !mine.ready) return 'Warm up as long as you like. Say when you are ready.';
  if (late.length) return `Waiting for ${list(late.map((m) => m.name))}.${me === r.host ? ' You can start without them.' : ''}`;
  if (me === r.host) return r.members.every((m) => m.bot || m.slot === me) ? 'Ready when you are.' : 'Everybody is ready. Start when you like.';
  return `Everybody is ready. Waiting for ${host?.name ?? 'the host'} to start.`;
}

export function createLobby(a: UIActions, b: Buttons, toast: (s: string) => void, menu: () => void): Lobby {
  let info: RoomInfo | null = null;
  let me = -1;
  const isHost = () => !!info && info.host === me;
  const myself = (): Member | undefined => info?.members.find((m) => m.slot === me);

  // ---------------------------------------------------------------- the code

  const link = () => `${location.origin}/r/${info?.code ?? ''}`;
  const copy = async (what: string, done: string) => {
    try {
      await navigator.clipboard.writeText(what);
      toast(done);
    } catch {
      toast(`Copying was blocked. The link is ${link()}`);
    }
  };
  const code = h('button', { type: 'button', class: 'room-code', onclick: () => (a.sound('press'), void copy(info?.code ?? '', 'Code copied')) });
  const share = b.word('Send the link', () => {
    if (isTouch() && navigator.share) {
      navigator.share({ title: 'Haboku', text: `Fight me on wet ink. Room ${info?.code}`, url: link() }).catch(() => undefined);
    } else void copy(link(), 'Link copied. Paste it to a friend.');
  });
  const call = h('div', { class: 'room-call' }, tate('合言葉'), h('div', { class: 'room-call-body' }, code, share));

  // ---------------------------------------------------------------- the people

  const rows: Row[] = Array.from({ length: MAX_PLAYERS }, (_, slot) => {
    const s = seal(SEALS[0]!.k, pigment(slot));
    const name = h('b', null);
    const note = h('span', null);
    const ping = h('span', { class: 'ping' });
    const kick = b.word('Remove', () => a.kick(slot), { cls: 'quiet kick', back: true });
    const add = h('div', { class: 'add' }, h('span', null, 'Add a bot'), h('span', { class: 'add-skills' }, ...SKILLS.map((k, i) => b.word(k, () => a.addBot(i), { cls: 'quiet', label: `Add a bot, ${k}` }))));
    const el = h('li', { class: 'who' }, s.el, h('div', { class: 'who-words' }, name, h('small', null, note, ping)), kick, add);
    return { el, seal: s, name, note, ping, kick, add };
  });
  const people = h('ul', { class: 'people' }, ...rows.map((r) => r.el));

  // ---------------------------------------------------------------- the rules

  const target = b.choice('Rounds to win', [3, 5, 7, 10].map((v) => ({ v, label: String(v) })), () => info?.settings.target ?? 5, (v) => a.settings({ target: v }));
  const targetText = h('span', { class: 'rule-text' });
  const open = b.choice('Who can join', [{ v: false, label: 'Friends' }, { v: true, label: 'Anyone' }], () => info?.settings.isPublic ?? false, (v) => a.settings({ isPublic: v }));
  const openRule = h('div', { class: 'rule' }, h('span', { class: 'rule-name' }, 'Open to'), open.el);
  const rules = h('div', { class: 'rules' }, h('div', { class: 'rule' }, h('span', { class: 'rule-name' }, 'First to'), target.el, targetText), openRule);

  // ---------------------------------------------------------------- the seal

  const start = b.stamp('始', 'Start the match', '', () => a.start());
  const blank = h('i', { class: 'blank' });
  const mine = seal(SEALS[0]!.k);
  const readyText = h('b', null);
  const readyNote = h('small', null);
  const ready = h('button', {
    type: 'button', class: 'stamp ready', onclick: () => {
      const v = !myself()?.ready;
      a.sound(v ? 'stamp' : 'back');
      a.ready(v);
    },
  }, h('span', { class: 'ready-seal' }, blank, mine.el), h('span', { class: 'stamp-words' }, readyText, readyNote));
  const waiting = h('p', { class: 'waiting', role: 'status' });
  const count = h('b', { class: 'count', hidden: true, 'aria-hidden': 'true' });
  const el = h('aside', { class: 'lobby', 'aria-label': 'Waiting room' }, h('div', { class: 'sheet sheet-side' },
    call, people, rules, h('div', { class: 'go' }, h('div', { class: 'until' }, count, waiting), start, ready),
    h('div', { class: 'lobby-foot' }, b.word('Leave', () => a.leave(), { cls: 'quiet', back: true }), b.word('Menu', menu, { cls: 'quiet' }))));

  return {
    el,
    room(r, slot) {
      info = r;
      me = slot;
      const host = isHost();
      show(call, !!r.code);
      text(code, r.code);
      attr(code, 'aria-label', `Room code ${[...r.code].join(' ')}. Copy it`);

      let firstEmpty = true;
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const row = rows[i]!;
        const m = r.members.find((x) => x.slot === i);
        const cls = m ? `who in${m.slot === me ? ' me' : ''}${m.ready || m.bot || m.slot === r.host ? ' ok' : ''}${m.connected ? '' : ' gone'}` : `who${host && firstEmpty ? ' adding' : ''}`;
        if (row.el.className !== cls) row.el.className = cls;
        show(row.add, !m && host && firstEmpty);
        show(row.kick, !!m && host && m.slot !== me);
        if (!m) {
          firstEmpty = false;
          text(row.name, '');
          text(row.note, '');
          text(row.ping, '');
          continue;
        }
        row.seal.set(SEALS[m.seal]?.k ?? '拳');
        text(row.name, m.name);
        const state = !m.connected ? 'lost the line' : m.bot ? `bot, ${SKILLS[m.skill] ?? 'normal'}` : m.slot === r.host ? 'host' : m.ready ? 'ready' : 'not ready';
        text(row.note, state);
        text(row.ping, m.bot || !m.connected || m.ping <= 0 ? '' : `, ${Math.round(m.ping)} ms`);
      }

      show(target.el, host);
      show(targetText, !host);
      text(targetText, `${r.settings.target} rounds`);
      show(openRule, host && !!r.code);
      target.sync();
      open.sync();

      show(start, host);
      show(ready, !host && me >= 0);
      attr(start, 'aria-disabled', r.members.length < 2 ? 'true' : null);
      const mineNow = myself();
      if (mineNow) {
        mine.set(SEALS[mineNow.seal]?.k ?? '拳');
        const on = mineNow.ready;
        if (on !== ready.classList.contains('on')) ready.classList.toggle('on', on);
        attr(ready, 'aria-pressed', String(on));
        text(readyText, on ? 'Ready' : 'I’m ready');
        text(readyNote, on ? 'Press again to take it back' : 'Stamp your seal');
      }
      const n = r.startsIn;
      show(count, !!n);
      if (n && text(count, String(n))) {
        // Struck again on every second near the end, so the corner of an eye catches it.
        count.classList.remove('hit');
        if (n <= 5) {
          void count.offsetWidth;
          count.classList.add('hit');
        }
      }
      text(waiting, me < 0 ? 'The room is full. You are watching.' : waitingFor(r, me));
    },
    primary() {
      (isHost() ? start : ready).click();
    },
    focus() {
      (isHost() ? start : ready).focus();
    },
  };
}
