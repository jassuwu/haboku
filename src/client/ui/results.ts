/** After the match: who won, and every round's painting hung up to look at. */
import { SEALS } from '../../shared/identity.ts';
import type { RoomInfo, World } from '../../shared/types.ts';
import type { PaintingCard, UIActions } from './api.ts';
import { list } from './lobby.ts';
import { attr, deep, h, ja, pigment, seal, show, tate, text, type Buttons } from './dom.ts';

export interface ResultsData {
  room: RoomInfo;
  world: World;
  mySlot: number;
  paintings: PaintingCard[];
  canRematch: boolean;
}
export interface Results {
  el: HTMLElement;
  set(o: ResultsData | null): void;
  /** Somebody asked for a rematch, or left. */
  room(r: RoomInfo): void;
  readonly on: boolean;
  back(): boolean;
  focusFirst(): void;
  /** The element that currently owns navigation. */
  scope(): HTMLElement;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function createResults(a: UIActions, b: Buttons): Results {
  let data: ResultsData | null = null;
  let at = -1;
  let hung = '';

  const who = seal('龍', 'var(--shu)', 'winner-seal');
  const name = h('h1', null);
  const how = h('p', { class: 'lead' });
  const peerless = h('div', { class: 'peerless sheet sheet-right', lang: 'ja', 'aria-hidden': 'true' }, h('span', null, '天下無双'), who.el);
  const wall = h('div', { class: 'wall', tabindex: '-1' });
  // Every round by its character. The ones hanging in view are dark, so it also says how much wall is left.
  const index = h('nav', { class: 'rounds', 'aria-label': 'All paintings' });
  const ranks = h('ul', { class: 'ranks' });
  const rematch = b.stamp('再戦', 'Rematch', '', () => a.rematch());
  // Guests cannot call it, but the room goes again once everybody has asked.
  const vote = b.word('I want a rematch', () => a.ready(true), { cls: 'vote' });
  const held = h('p', { class: 'waiting', role: 'status' });
  const el = h('section', { class: 'screen results', hidden: true, 'aria-label': 'Results' },
    h('header', { class: 'verdict' }, name, how),
    h('div', { class: 'hall' }, wall, index),
    h('footer', { class: 'after' }, ranks, h('div', { class: 'after-go' }, held, vote, rematch, b.word('Leave', () => a.leave(), { back: true }))),
    peerless);

  // Many short rounds hang past the edge; an ordinary wheel should walk along them.
  wall.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || wall.scrollWidth <= wall.clientWidth) return;
    e.preventDefault();
    wall.scrollLeft += e.deltaY;
  }, { passive: false });

  /** Marks what can be seen, and puts the index away when that is everything. */
  function seen() {
    const all = wall.children as HTMLCollectionOf<HTMLElement>;
    // The winner's sheet lies over the right end of the wall.
    const edge = wall.clientWidth - parseFloat(getComputedStyle(wall).scrollPaddingRight || '0');
    let hidden = 0;
    for (let i = 0; i < all.length; i++) {
      const x = all[i]!.offsetLeft - wall.scrollLeft;
      const inView = x > -all[i]!.offsetWidth * 0.3 && x + all[i]!.offsetWidth * 0.7 < edge;
      if (!inView) hidden++;
      index.children[i]?.classList.toggle('in', inView);
    }
    if (hidden) index.classList.add('needed');
  }
  let looking = 0;
  const lookAgain = () => (looking ||= requestAnimationFrame(() => {
    looking = 0;
    if (data) seen();
  }));
  wall.addEventListener('scroll', lookAgain, { passive: true });
  addEventListener('resize', () => {
    index.classList.remove('needed');
    lookAgain();
  });
  const walkTo = (i: number) => (wall.children[i] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });

  // ---------------------------------------------------------------- one painting, close up

  const big = h('img', { alt: '' });
  const bigKanji = tate('', 'big');
  const bigName = h('b', null);
  const bigNote = h('span', null);
  const prev = b.word('Previous', () => look(at - 1));
  const next = b.word('Next', () => look(at + 1));
  const save = b.word('Save this painting', () => a.savePainting(at));
  const send = b.word('Share this painting', () => a.sharePainting?.(at));
  const close = b.word('Close', () => shut(), { back: true });
  const closer = h('div', { class: 'closer', hidden: true, role: 'dialog', 'aria-label': 'Painting' },
    h('figure', null, big, h('figcaption', null, bigKanji, h('p', null, bigName, bigNote))),
    h('div', { class: 'closer-ways' }, prev, next, save, a.sharePainting ? send : null, close));
  el.append(closer);

  const winnerOf = (p: PaintingCard) => data?.room.members.find((m) => m.slot === p.winner)?.name;
  const tale = (p: PaintingCard) => (p.winner < 0 ? 'Nobody was left standing' : `Won by ${winnerOf(p) ?? 'somebody who left'}`);

  function look(i: number) {
    const p = data?.paintings[i];
    if (!p) return;
    at = i;
    big.src = p.url;
    big.alt = `Round ${p.round}, ${p.meaning}. ${tale(p)}`;
    text(bigKanji, p.kanji);
    text(bigName, p.meaning);
    text(bigNote, `Round ${p.round}. ${tale(p)}`);
    show(prev, data!.paintings.length > 1);
    show(next, data!.paintings.length > 1);
    prev.disabled = i === 0;
    next.disabled = i === data!.paintings.length - 1;
    if (closer.hidden) {
      closer.hidden = false;
      save.focus({ preventScroll: true });
    }
  }
  function shut() {
    if (closer.hidden) return;
    closer.hidden = true;
    // Leafing through may have led far from where it started.
    walkTo(at);
    (wall.children[at]?.querySelector('button') as HTMLElement | null)?.focus({ preventScroll: true });
    at = -1;
  }
  big.addEventListener('click', shut);

  // ---------------------------------------------------------------- the wall

  function hang(p: PaintingCard, i: number): HTMLElement {
    const img = h('img', { src: p.url, alt: '', loading: i > 5 ? 'lazy' : 'eager', decoding: 'async', draggable: 'false' });
    const open = h('button', { type: 'button', class: 'scroll-open', 'aria-label': `Round ${p.round}, ${p.meaning}. ${tale(p)}. Look closer` },
      h('span', { class: 'cord' }), h('span', { class: 'rod' }), h('span', { class: 'mount' }, img), h('span', { class: 'rod low' }));
    open.addEventListener('click', () => {
      a.sound('press');
      look(i);
    });
    open.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && a.sound('hover'));
    const keep = b.word('Save', () => a.savePainting(i), { cls: 'quiet', label: `Save the painting of round ${p.round}` });
    const give = a.sharePainting && b.word('Share', () => a.sharePainting?.(i), { cls: 'quiet', label: `Share the painting of round ${p.round}` });
    const f = h('figure', { class: 'scroll' }, open, h('figcaption', null, ja(p.kanji), h('span', null, h('b', null, p.meaning), h('small', null, p.winner < 0 ? 'nobody' : (winnerOf(p) ?? 'gone'))), h('span', { class: 'scroll-ways' }, keep, give || null)));
    f.style.setProperty('--i', String(Math.min(i, 8)));
    if (p.winner >= 0) f.style.setProperty('--slot', deep(p.winner));
    return f;
  }

  function votes() {
    if (!data) return;
    const { room, mySlot, canRematch } = data;
    const people = room.members.filter((m) => !m.bot && m.connected);
    const me = people.find((m) => m.slot === mySlot);
    const asked = people.filter((m) => m.ready && m.slot !== mySlot).map((m) => m.name);
    const quiet = people.filter((m) => !m.ready && m.slot !== mySlot).map((m) => m.name);
    show(rematch, canRematch);
    show(vote, !canRematch && !!me && !me.ready);
    text(held, me?.ready && !canRematch ? `Waiting for ${list(quiet) || 'the others'}.` : asked.length ? `${list(asked)} ${asked.length > 1 ? 'want' : 'wants'} a rematch.` : '');
  }

  return {
    el,
    room(r) {
      if (!data) return;
      data.room = r;
      votes();
    },
    get on() {
      return !el.hidden;
    },
    set(o) {
      const first = !data;
      data = o && { ...o };
      if (!o) {
        hung = '';
        el.hidden = true;
        closer.hidden = true;
        wall.replaceChildren();
        at = -1;
        return;
      }
      const { world: w, room } = o;
      const win = room.members.find((m) => m.slot === w.winner);
      const wins = (s: number) => w.players[s]?.wins ?? 0;
      const order = [...room.members].sort((p, q) => wins(q.slot) - wins(p.slot) || (w.players[q.slot]?.kills ?? 0) - (w.players[p.slot]?.kills ?? 0));
      const second = order.find((m) => m !== win);
      show(peerless, !!win);
      if (win) who.set(SEALS[win.seal]?.k ?? '拳');
      text(name, win ? `${win.name} wins` : 'Nobody wins');
      text(how, win ? `${plural(wins(win.slot), 'round')} to ${second ? wins(second.slot) : 0}. No equal under heaven.` : 'The ink dried before anybody did.');

      const now = o.paintings.map((p) => p.url).join();
      if (now !== hung) {
        hung = now;
        wall.replaceChildren(...o.paintings.map(hang));
        const n = o.paintings.length;
        // A handful hangs side by side. More than that, and the next one is cut on purpose: the wall goes on.
        wall.style.setProperty('--n', String(n));
        wall.classList.toggle('few', n <= 4);
        wall.classList.toggle('trio', n <= 3);
        index.classList.remove('needed');
        index.replaceChildren(...o.paintings.map((p, i) => {
          const m = h('button', { type: 'button', class: 'round', 'aria-label': `Round ${p.round}, ${p.meaning}` }, ja(p.kanji));
          m.addEventListener('click', () => {
            a.sound('press');
            walkTo(i);
          });
          return m;
        }));
      }
      ranks.replaceChildren(...order.map((m) => {
        const s = seal(SEALS[m.seal]?.k ?? '拳', pigment(m.slot));
        const p = w.players[m.slot];
        return h('li', { class: m.slot === o.mySlot ? 'me' : '' }, s.el, h('span', { class: 'tally' }, String(p?.wins ?? 0)), h('span', { class: 'rank-words' }, null, h('b', null, m.name), h('small', null, `${plural(p?.wins ?? 0, 'round')}, ${plural(p?.kills ?? 0, 'kill')}`)));
      }));
      ranks.classList.toggle('crowd', order.length > 3);
      votes();
      attr(el, 'data-n', o.paintings.length);
      el.hidden = false;
      if (first) wall.scrollLeft = 0;
      lookAgain();
    },
    back() {
      if (closer.hidden) return false;
      a.sound('back');
      shut();
      return true;
    },
    focusFirst() {
      (data?.canRematch ? rematch : (wall.querySelector('button') ?? el.querySelector<HTMLElement>('.after .word')))?.focus({ preventScroll: true });
    },
    scope: () => (closer.hidden ? el : closer),
  };
}
