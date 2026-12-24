/**
 * The title: a torn sheet along the bottom with your signature on the left. Everything before a game happens on
 * that one sheet; its right side turns from the menu to the seals, the practice bout, an invitation, a wait or
 * a failure without ever moving the signature.
 */
import { SEALS } from '../../shared/identity.ts';
import type { UIActions } from './api.ts';
import { h, seal, show, tate, text, type Buttons, type Kid } from './dom.ts';
import { NAME_MAX, cleanName, isTouch, linkedRoom, parseCode, randomName, type Store } from './store.ts';
import { askAbout, watchRoom, type RoomNews } from './room-news.ts';

export type View = 'menu' | 'seals' | 'practice' | 'invite' | 'wait' | 'error';

export interface Title {
  el: HTMLElement;
  sheet: HTMLElement;
  view(v: View, detail?: string): void;
  readonly at: View;
  /** Where the title starts: an invitation if the address holds one, else the menu. */
  home(): void;
  back(): boolean;
  focusFirst(): void;
  /** In a room: the invitation has been used up. */
  arrived(): void;
}

export function createTitle(a: UIActions, store: Store, b: Buttons, open: (page: 'settings' | 'controls' | 'credits') => void): Title {
  const { profile } = store;
  let at: View = 'menu';
  let last: (() => void) | null = null;
  let lastCode = '';
  /** Read once, now: the app rewrites the address as soon as it shows the title. */
  let invited = linkedRoom();

  // ---------------------------------------------------------------- signature

  const mine = seal(SEALS[profile.seal]!.k, 'var(--shu)', 'mine');
  const sealName = h('span', { class: 'sign-seal-name' });
  const sealBtn = h('button', { type: 'button', class: 'sign-seal', onclick: () => (a.sound('press'), view(at === 'seals' ? 'menu' : 'seals')) }, mine.el, sealName);
  const name = h('input', {
    class: 'name', id: 'ui-name', type: 'text', value: profile.name, autocomplete: 'off', autocapitalize: 'words',
    spellcheck: 'false', enterkeyhint: 'done', maxlength: NAME_MAX,
  });
  name.addEventListener('input', () => {
    const n = cleanName(name.value);
    if (n) profile.name = n;
    store.saveProfile();
    fit();
  });
  /** The line is long enough for every name we make up; one typed in capitals is written a little smaller. */
  const fit = () => {
    name.style.fontSize = '';
    const { clientWidth: w, scrollWidth: full } = name;
    if (w && full > w) name.style.fontSize = `${(parseFloat(getComputedStyle(name).fontSize) * Math.max(0.6, w / full)).toFixed(1)}px`;
  };
  addEventListener('resize', fit);
  void document.fonts.ready.then(fit);
  name.addEventListener('blur', () => {
    name.value = profile.name;
    fit();
  });
  name.addEventListener('focus', () => name.select());
  name.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    name.blur();
    if (at === 'invite') (invite.hidden ? own : invite).click();
    else focusFirst();
  });
  const shuffle = b.word('Shuffle', () => {
    profile.name = name.value = randomName(profile.name);
    store.saveProfile();
    fit();
  }, { cls: 'quiet', label: 'Pick another random name' });
  const sign = h('div', { class: 'sign' }, sealBtn, h('div', { class: 'sign-name' }, h('div', { class: 'field' }, name), h('div', { class: 'sign-under' }, h('label', { for: 'ui-name' }, 'Your name'), shuffle)));

  const setSeal = (i: number) => {
    profile.seal = i;
    store.saveProfile();
    mine.set(SEALS[i]!.k);
    text(sealName, 'Change seal');
    sealBtn.setAttribute('aria-label', `Your seal is ${SEALS[i]!.en}. Change it`);
    mine.el.classList.remove('hit');
    void mine.el.offsetWidth;
    mine.el.classList.add('hit');
  };

  // ---------------------------------------------------------------- menu

  const go = (run: () => void, code = '') => () => {
    last = run;
    lastCode = code;
    run();
  };
  const play = b.stamp('仲間', 'Play with friends', 'Opens a room and gives you a code to send', go(() => a.create({ ...profile })));
  const code = codeField(b, 'ui-code', (c) => go(() => a.join({ ...profile }, c), c)(), () => a.sound('error'));
  const row = (jp: string, head: Kid, note: string, extra?: Kid) => h('div', { class: 'item' }, tate(jp), h('div', { class: 'item-body' }, head, extra, h('small', null, note)));
  const menu = h('div', { class: 'view menu' },
    h('div', { class: 'item first' }, play),
    row('合言葉', h('label', { class: 'item-head', for: 'ui-code' }, 'Join with a code'), 'Four letters from a friend', code.el),
    row('飛び入り', b.word('Quick match', go(() => a.quick({ ...profile })), { cls: 'item-head' }), 'Drop in on whoever is fighting'),
    row('稽古', b.word('Practice', () => view('practice'), { cls: 'item-head' }), 'You against the bots'));

  // ---------------------------------------------------------------- seals

  const grid = h('div', { class: 'seal-grid', role: 'radiogroup', 'aria-label': 'Seals' });
  const cells = SEALS.map((s, i) => {
    const cellSeal = seal(s.k, 'var(--sumi)');
    const c = h('button', { type: 'button', class: 'seal-cell', role: 'radio', 'aria-label': s.en }, cellSeal.el, h('small', null, s.en));
    c.addEventListener('click', () => {
      a.sound('stamp');
      setSeal(i);
      syncSeals();
    });
    c.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && a.sound('hover'));
    grid.append(c);
    return c;
  });
  const syncSeals = () => cells.forEach((c, i) => c.setAttribute('aria-checked', String(i === profile.seal)));
  const seals = h('div', { class: 'view seals' }, tate('判子', 'big'), grid, b.word('Done', () => home(), { back: true }));

  // ---------------------------------------------------------------- practice

  const bout = { bots: 2, skill: 1 };
  const bots = b.choice('How many bots', [1, 2, 3, 4, 5].map((v) => ({ v, label: String(v) })), () => bout.bots, (v) => (bout.bots = v));
  const skill = b.choice('How good they are', [{ v: 0, label: 'Easy' }, { v: 1, label: 'Normal' }, { v: 2, label: 'Hard' }], () => bout.skill, (v) => (bout.skill = v));
  const start = b.stamp('稽古', 'Start practice', '', go(() => a.practice({ ...profile }, bout.bots, bout.skill)));
  const practice = h('div', { class: 'view practice' },
    h('div', { class: 'ask' }, h('span', { class: 'ask-q' }, 'How many bots?'), bots.el),
    h('div', { class: 'ask' }, h('span', { class: 'ask-q' }, 'How good?'), skill.el),
    start, b.word('Back', () => view('menu'), { back: true }));

  // ---------------------------------------------------------------- invitation

  const challenge = h('b', { class: 'challenge' });
  const roomNote = h('p', { class: 'room-note', role: 'status' });
  // Whatever we hear about the room, the seal stays live: news can be late, and the door is the server's.
  const invite = b.stamp('参戦', 'Join the fight', '', () => {
    const c = invited;
    go(() => a.join({ ...profile }, c), c)();
  });
  // Nobody behind the door any more: opening a room becomes the red seal, and trying it anyway a side door.
  const own = b.stamp('仲間', 'Open a room', '', go(() => a.create({ ...profile })));
  const anyway = b.word('Try it anyway', () => invite.click());
  const invitation = h('div', { class: 'view invite' },
    tate('果たし状', 'big'),
    h('div', { class: 'invite-words' }, challenge, roomNote),
    invite, own,
    h('div', { class: 'invite-ways' }, anyway, b.word('No thanks', () => decline(), { back: true })));
  const tell = (news: RoomNews | null) => {
    const { head, note, open: way } = askAbout(invited, news);
    text(challenge, head);
    text(roomNote, note);
    const moved = document.activeElement === (way === 'gone' ? invite : own);
    show(invite, way !== 'gone');
    show(own, way === 'gone');
    show(anyway, way === 'gone');
    if (moved) focusFirst();
  };
  const news = watchRoom(() => (at === 'invite' ? invited : ''), tell);

  // ---------------------------------------------------------------- waiting, failing

  const waitText = h('p', { class: 'lead', role: 'status' });
  const wait = h('div', { class: 'view wait' }, h('i', { class: 'turning' }), waitText, b.word('Cancel', () => {
    a.leave();
    home();
  }, { back: true }));

  const errText = h('p', { class: 'lead', role: 'alert' });
  const errCode = codeField(b, 'ui-code-again', (c) => go(() => a.join({ ...profile }, c), c)(), () => a.sound('error'));
  // An outdated tab cannot be talked into working; only a reload helps.
  let stale = false;
  const again = b.word('Try again', () => (stale ? location.reload() : last ? last() : home()));
  const failed = h('div', { class: 'view error' }, tate('あいにく', 'big'), h('div', { class: 'error-words' }, errText, h('div', { class: 'error-ways' }, errCode.el, again, b.word('Back to the menu', () => decline(), { back: true }))));

  // ---------------------------------------------------------------- sheet

  const views: Record<View, HTMLElement> = { menu, seals, practice, invite: invitation, wait, error: failed };
  const sheet = h('div', { class: 'sheet sheet-bottom' }, sign, h('div', { class: 'views' }, ...Object.values(views)));
  const el = h('section', { class: 'screen title', 'aria-label': 'Haboku' },
    h('header', { class: 'mast' }, h('h1', null, 'Haboku'), h('p', null, 'Fight your friends on giant brushstrokes.')),
    h('nav', { class: 'tucked', 'aria-label': 'More' },
      b.word('Controls', () => open('controls'), { cls: 'quiet' }), b.word('Settings', () => open('settings'), { cls: 'quiet' }), b.word('Credits', () => open('credits'), { cls: 'quiet' })),
    sheet);

  function view(v: View, detail = '') {
    at = v;
    el.dataset['view'] = v;
    for (const k in views) {
      const on = k === v;
      // Kept in the layout, so the sheet never changes height.
      views[k as View].inert = !on;
      views[k as View].classList.toggle('on', on);
    }
    if (v === 'seals') syncSeals();
    if (v === 'invite') {
      tell(news.latest(invited));
      news.ask();
    }
    if (v === 'wait') text(waitText, detail || 'Grinding the ink');
    if (v === 'error') {
      text(errText, detail);
      stale = /refresh|reload/i.test(detail);
      text(again.firstElementChild!, stale ? 'Refresh' : 'Try again');
      const byCode = !!lastCode && !stale;
      show(errCode.el, byCode);
      show(again, !byCode);
      if (byCode) errCode.set(lastCode);
    }
    if (document.activeElement === document.body || el.contains(document.activeElement)) focusFirst();
  }
  function focusFirst() {
    const first: Record<View, () => HTMLElement> = {
      menu: () => play, seals: () => cells[profile.seal]!, practice: () => start, invite: () => (invite.hidden ? own : invite), wait: () => wait.querySelector('button')!,
      error: () => (!errCode.el.hidden && !isTouch() ? errCode.input : again.hidden ? failed.querySelector<HTMLElement>('.error-ways > button:last-child')! : again),
    };
    first[at]().focus({ preventScroll: true });
  }
  function home() {
    view(invited ? 'invite' : 'menu');
  }
  function decline() {
    invited = '';
    if (linkedRoom()) history.replaceState(null, '', '/');
    view('menu');
  }

  setSeal(profile.seal);
  mine.el.classList.remove('hit');
  home();
  return {
    el, sheet, view, home, focusFirst,
    arrived() {
      invited = '';
    },
    get at() {
      return at;
    },
    back() {
      if (at === 'menu' || at === 'invite') return false;
      a.sound('back');
      if (at === 'wait') a.leave();
      home();
      return true;
    },
  };
}

/** Four blanks to write in. One real input lies over them, so paste, autofill and phone keyboards all work. */
function codeField(b: Buttons, id: string, join: (code: string) => void, bad: () => void) {
  let v = '';
  const slots = [0, 1, 2, 3].map(() => h('i', null));
  const input = h('input', {
    id, type: 'text', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false',
    enterkeyhint: 'go', 'aria-label': 'Room code, four letters',
  });
  const set = (s: string) => {
    v = parseCode(s);
    if (input.value !== v) input.value = v;
    slots.forEach((el, i) => {
      text(el, v[i] ?? '');
      el.classList.toggle('next', i === Math.min(v.length, 3));
    });
    el.classList.toggle('full', v.length === 4);
  };
  const submit = () => {
    if (v.length === 4) return join(v);
    bad();
    input.focus();
    el.classList.remove('shy');
    void el.offsetWidth;
    el.classList.add('shy');
  };
  input.addEventListener('input', () => set(input.value));
  input.addEventListener('paste', (e) => {
    e.preventDefault();
    set(e.clipboardData?.getData('text') ?? '');
  });
  // The caret lives in the blanks, so keep the real one at the end.
  input.addEventListener('focus', () => input.setSelectionRange(v.length, v.length));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  });
  const btn = b.word('Join', submit);
  const el = h('div', { class: 'code' }, h('div', { class: 'field code-slots' }, ...slots, input), btn);
  set('');
  return { el, input, set };
}
