/** The few DOM helpers everything here is made from. */
import { PIGMENTS, VERMILION } from '../../shared/identity.ts';
import type { UIActions } from './api.ts';
import { sealMask } from './brush.ts';

export type Kid = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | ((e: any) => void) | null | undefined>;

/** `on*` functions become listeners, `true`/`false` toggle bare attributes, everything else is set as is. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) for (const k in attrs) attr(el, k, attrs[k]);
  for (const c of kids) if (c) el.append(c);
  return el;
}

export function attr(el: Element, k: string, v: Attrs[string]): void {
  if (typeof v === 'function') el.addEventListener(k.slice(2), v);
  else if (v === false || v === null || v === undefined) el.removeAttribute(k);
  else el.setAttribute(k, v === true ? '' : String(v));
}

/** Assign only when different: writing the same text still costs a layout. */
export function text(el: Element, s: string): boolean {
  if (el.textContent === s) return false;
  el.textContent = s;
  return true;
}
export function show(el: HTMLElement, on: boolean): void {
  if (el.hidden === on) el.hidden = !on;
}

/** Vertical Japanese. Decorative twins of an English label are hidden from screen readers. */
export const tate = (s: string, cls = ''): HTMLElement => h('span', { class: `tate ${cls}`, lang: 'ja', 'aria-hidden': 'true' }, s);
export const ja = (s: string, cls = ''): HTMLElement => h('span', { class: `ja ${cls}`, lang: 'ja', 'aria-hidden': 'true' }, s);

export const css = (n: number): string => '#' + n.toString(16).padStart(6, '0');
export const pigment = (slot: number): string => css(PIGMENTS[slot]?.hex ?? VERMILION);
export const deep = (slot: number): string => css(PIGMENTS[slot]?.deep ?? 0x17130f);

export interface SealEl {
  el: HTMLElement;
  set(kanji: string, color?: string): void;
}
export function seal(kanji: string, color = 'var(--shu)', cls = ''): SealEl {
  const ink = h('i', null);
  const el = h('span', { class: `seal ${cls}`, 'aria-hidden': 'true' }, ink);
  let now = '';
  const s: SealEl = {
    el,
    set(k, c) {
      if (c) el.style.setProperty('--ink', c);
      if (k === now) return;
      now = k;
      void sealMask(k).then((m) => {
        if (now !== k) return;
        ink.style.webkitMaskImage = m;
        ink.style.maskImage = m;
        el.classList.add('inked');
      });
    },
  };
  s.set(kanji, color);
  return s;
}

export type Say = UIActions['sound'];

export interface Buttons {
  /** Plain words with a brush line under them. */
  word(label: Kid, press: () => void, o?: { cls?: string; back?: boolean; label?: string }): HTMLButtonElement;
  /** The one red thing on a screen: a seal you press. */
  stamp(kanji: string, label: string, note: string, press: () => void): HTMLButtonElement;
  /** A row of choices; the brush circles the chosen one. */
  choice<T extends string | number | boolean>(name: string, items: readonly { v: T; label: string; ja?: string }[], get: () => T, set: (v: T) => void): Choice;
}
export interface Choice {
  el: HTMLElement;
  sync(): void;
}

export function makeButtons(say: Say): Buttons {
  const wire = (b: HTMLButtonElement) => {
    b.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && !b.disabled && say('hover'));
    return b;
  };
  return {
    word(label, press, o = {}) {
      const b = h('button', { type: 'button', class: `word ${o.cls ?? ''}`, 'aria-label': o.label }, h('span', null, label));
      b.addEventListener('click', () => {
        say(o.back ? 'back' : 'press');
        press();
      });
      return wire(b);
    },
    stamp(kanji, label, note, press) {
      const s = seal(kanji);
      const b = h('button', { type: 'button', class: 'stamp' }, s.el, h('span', { class: 'stamp-words' }, h('b', null, label), note && h('small', null, note)));
      b.addEventListener('click', () => {
        if (b.getAttribute('aria-disabled') === 'true') return say('error');
        b.classList.remove('hit');
        void b.offsetWidth;
        b.classList.add('hit');
        say('stamp');
        press();
      });
      return wire(b);
    },
    choice(name, items, get, set) {
      const all = items.map((it) => {
        const b = h('button', { type: 'button', class: 'opt', role: 'radio' }, it.ja ? ja(it.ja) : null, h('span', null, it.label));
        b.addEventListener('click', () => {
          if (get() !== it.v) {
            set(it.v);
            say('press');
          }
          sync();
        });
        return wire(b);
      });
      const el = h('div', { class: items.some((i) => i.label.length > 2) ? 'choice words' : 'choice', role: 'radiogroup', 'aria-label': name }, ...all);
      const sync = () => {
        const v = get();
        items.forEach((it, i) => all[i]!.setAttribute('aria-checked', String(it.v === v)));
      };
      sync();
      return { el, sync };
    },
  };
}
