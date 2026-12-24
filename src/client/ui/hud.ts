/**
 * In the fight. One row of seals along the top, your weapon in the corner, nothing else unless something is
 * wrong. update() runs every frame, so it compares plain numbers and only then touches the page.
 */
import { MAX_PLAYERS } from '../../shared/constants.ts';
import { SEALS } from '../../shared/identity.ts';
import { Phase, W, type RoomInfo, type World } from '../../shared/types.ts';
import { WEAPONS } from '../../shared/weapons.ts';
import type { NetStats } from '../net/api.ts';
import { EMOTES, type UIActions } from './api.ts';
import { attr, h, ja, pigment, seal, show, text, type Buttons } from './dom.ts';
import type { Store } from './store.ts';

export interface Hud {
  el: HTMLElement;
  room(r: RoomInfo, me: number): void;
  update(w: World, me: number, stats: NetStats): void;
  emote(slot: number, n: number): void;
}

/** Ticks between looks at the connection, and how long it must be bad (or good) before saying so. */
const NET_EVERY = 20;

/** Weapons that do nothing much on a tap. Said for the first few pickups of each, then never again. */
const HOLD: Record<number, string> = { [W.Yumi]: 'hold to draw', [W.Kaminari]: 'hold to charge', [W.Hi]: 'hold to spray', [W.Dokyu]: 'hold to spray', [W.Fude]: 'hold to paint' };
const LESSONS = 2;
/** Frames in hand before a pickup counts, so a mispredicted one, or one lost at once, teaches nothing. */
const LEARNED = 50;

export function createHud(a: UIActions, store: Store, b: Buttons, menu: () => void): Hud {
  const people = Array.from({ length: MAX_PLAYERS }, (_, slot) => {
    const s = seal(SEALS[0]!.k, pigment(slot));
    const name = h('b', null);
    const wins = h('span', { class: 'wins' });
    const mood = ja('', 'mood');
    const el = h('li', { class: 'fighter', hidden: true }, h('span', { class: 'fighter-seal' }, s.el, h('i', { class: 'struck' }), mood), h('div', null, name, wins));
    el.style.setProperty('--slot', pigment(slot));
    return { el, seal: s, name, wins, mood, label: '', active: false, alive: 1, won: -1, target: -1, moodTimer: 0 };
  });
  const row = h('ul', { class: 'fighters' }, ...people.map((p) => p.el));

  const kanji = ja('', 'weapon-kanji');
  const wName = h('b', null);
  const left = h('small', null);
  const inkLeft = h('i', { class: 'ink-left' });
  const hold = h('b', { class: 'hold-hint', hidden: true });
  const weapon = h('div', { class: 'weapon' }, kanji, h('div', null, h('span', { class: 'weapon-name' }, wName, left), h('span', { class: 'ink-line' }, inkLeft)), hold);

  const trouble = h('p', { class: 'trouble', role: 'status' });
  const moods = h('div', { class: 'moods' }, ...EMOTES.map((k, i) => {
    const btn = h('button', { type: 'button', class: 'mood-pick', 'aria-label': ['Laugh', 'Rage', 'Cry', 'Bow'][i] }, ja(k));
    btn.addEventListener('click', () => {
      a.emote(i);
      moods.classList.remove('open');
    });
    return btn;
  }));
  moods.prepend(h('button', { type: 'button', class: 'mood-open', 'aria-label': 'Emotes', onclick: () => moods.classList.toggle('open') }, ja(EMOTES[0])));

  const menuBtn = b.word('Menu', menu, { cls: 'quiet hud-menu' });
  const el = h('div', { class: 'hud' }, row, h('div', { class: 'hud-corner' }, moods, menuBtn), weapon, trouble);

  let wId = -1;
  let ammo = -1;
  let lesson = 0;
  let netIn = 0;
  let bad = 0;
  let said = '';

  function setWins(p: (typeof people)[number], won: number, target: number) {
    if (p.target !== target) {
      p.wins.replaceChildren(...Array.from({ length: target }, () => h('i', null)));
      p.wins.classList.toggle('many', target > 5);
    }
    const marks = p.wins.children;
    for (let i = 0; i < marks.length; i++) {
      marks[i]!.classList.toggle('won', i < won);
      marks[i]!.classList.toggle('new', p.won >= 0 && i >= p.won && i < won);
    }
    p.won = won;
    p.target = target;
    attr(p.wins, 'aria-label', `${won} of ${target} rounds`);
  }

  return {
    el,
    room(r, me) {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const p = people[i]!;
        const m = r.members.find((x) => x.slot === i);
        if (!m) continue;
        p.seal.set(SEALS[m.seal]?.k ?? '拳');
        text(p.name, m.name);
        p.el.classList.toggle('me', i === me);
        p.el.classList.toggle('gone', !m.connected);
      }
    },
    update(w, me, stats) {
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const s = w.players[i];
        const p = people[i]!;
        const active = !!s?.active;
        if (active !== p.active) show(p.el, (p.active = active));
        if (!s || !active) continue;
        const alive = w.phase === Phase.Intro ? 1 : s.alive;
        if (alive !== p.alive) {
          p.alive = alive;
          p.el.classList.toggle('dead', !alive);
        }
        if (s.wins !== p.won || w.target !== p.target) setWins(p, s.wins, w.target);
      }

      const mine = me >= 0 ? w.players[me] : undefined;
      const id = mine?.alive && w.phase !== Phase.Intro ? mine.weapon : 0;
      if (id !== wId) {
        wId = id;
        ammo = -1;
        weapon.classList.toggle('held', id > 0);
        const info = WEAPONS[id];
        // Fists show nothing; keep the old words so they can fade out with the weapon.
        if (id > 0 && info) {
          text(kanji, info.kanji);
          text(wName, info.name);
          show(left, info.ammo < 100);
          const how = HOLD[id];
          const teach = !!how && (store.held[id] ?? 0) < LESSONS;
          lesson = teach ? LEARNED : 0;
          if (teach) text(hold, how);
          show(hold, teach);
        }
      }
      if (lesson > 0 && id > 0 && --lesson === 0) {
        store.held[id] = (store.held[id] ?? 0) + 1;
        store.saveHeld();
      }
      if (id > 0 && mine) {
        const max = WEAPONS[id]?.ammo ?? 1;
        // Whole uses for things you count, coarse steps for things that pour.
        const now = max < 100 ? Math.ceil(mine.ammo) : Math.ceil((mine.ammo / max) * 40);
        if (now !== ammo) {
          ammo = now;
          const f = Math.min(1, Math.max(0, mine.ammo / max));
          inkLeft.style.setProperty('--left', f.toFixed(3));
          if (max < 100) text(left, now > 0 ? `${now} left` : 'dry, throw it');
          else if (now <= 0 !== !left.hidden) show(left, now <= 0), text(left, 'dry, throw it');
          weapon.classList.toggle('dry', now <= 0);
        }
      }

      if (--netIn <= 0) {
        netIn = NET_EVERY;
        // `lead` is how far prediction has run past the last word from the server: a stall shows there first.
        const stalled = stats.lead > 60;
        const slow = stats.rtt > 260 || stats.jitter > 90;
        bad = Math.max(0, Math.min(6, bad + (stalled ? 3 : slow ? 1 : -1)));
        const say = bad >= 3 ? (stalled ? 'The line has gone quiet. Holding on.' : `Slow connection, ${Math.round(stats.rtt / 10) * 10} ms`) : bad === 0 ? '' : said;
        if (say !== said) {
          said = say;
          if (say) text(trouble, say);
          trouble.classList.toggle('on', !!say);
        }
      }
    },
    emote(slot, n) {
      const p = people[slot];
      const k = EMOTES[n];
      if (!p || !k) return;
      text(p.mood, k);
      p.mood.classList.remove('on');
      void p.mood.offsetWidth;
      p.mood.classList.add('on');
      clearTimeout(p.moodTimer);
      p.moodTimer = window.setTimeout(() => p.mood.classList.remove('on'), 1500);
    },
  };
}
