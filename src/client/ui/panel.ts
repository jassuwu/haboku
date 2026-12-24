/** A long strip pulled in from the right margin: menu, settings, controls, credits. */
import type { Settings, UIActions } from './api.ts';
import { attr, h, ja, show, tate, text, type Buttons, type Kid } from './dom.ts';
import type { Store } from './store.ts';

export type Page = 'menu' | 'settings' | 'controls' | 'credits';
export type Device = 'keys' | 'pad' | 'touch';

export interface Panel {
  el: HTMLElement;
  open(p: Page): void;
  close(): void;
  back(): boolean;
  readonly on: boolean;
  /** Which controls the reference shows first. */
  device(d: Device): void;
  /** Whether there is a fight to go back to, and a room to leave. */
  playing: boolean;
}

const HEAD: Record<Page, [string, string]> = { menu: ['一息', 'Take a breath'], settings: ['設定', 'Settings'], controls: ['手ほどき', 'Controls'], credits: ['奥付', 'Credits'] };

// The document is written by several people and may land after this does.
const notes = Object.values(import.meta.glob<string>('../../../docs/CREDITS.md', { query: '?raw', import: 'default', eager: true }))[0] ?? '';

/** Keys and buttons as small ink stamps. */
const key = (...k: string[]): HTMLElement => h('span', { class: 'keys' }, ...k.map((s) => h('kbd', { class: s.length > 2 ? 'wide' : '' }, s)));

const REFERENCE: Record<Device, { name: string; rows: [Kid, string, string?][] }> = {
  keys: {
    name: 'Keyboard',
    rows: [
      [key('A', 'D'), 'Move'],
      [key('W', 'Space'), 'Jump', 'Hold to go higher. Works off walls too'],
      [key('S'), 'Drop through a thin stroke, or fall faster'],
      [key('Mouse'), 'Aim'],
      [key('Left click'), 'Attack', 'Hold to draw a bow or charge thunder'],
      [key('Right click'), 'Guard', 'Raise it at the last moment to parry'],
      [key('E'), 'Throw your weapon'],
      [key('1', '2', '3', '4'), 'Laugh, rage, cry, bow'],
      [key('Esc'), 'Menu'],
    ],
  },
  pad: {
    name: 'Gamepad',
    rows: [
      [key('Left stick'), 'Move', 'Down drops through a thin stroke'],
      [key('A', 'LB'), 'Jump', 'Hold to go higher. Works off walls too'],
      [key('Right stick'), 'Aim'],
      [key('RT', 'X'), 'Attack', 'Hold to draw a bow or charge thunder'],
      [key('LT', 'RB'), 'Guard', 'Raise it at the last moment to parry'],
      [key('B', 'Y'), 'Throw your weapon'],
      [key('View'), 'A random emote'],
      [key('Menu'), 'Menu'],
    ],
  },
  touch: {
    name: 'Touch',
    rows: [
      [key('Left thumb'), 'Move', 'Push up to jump, down to drop'],
      [key('Right thumb'), 'Aim and attack', 'Drag to swing. Hold, then let go, for a bow'],
      [key('Tap right'), 'One quick attack'],
      [ja('跳', 'glyph'), 'Jump'],
      [ja('守', 'glyph'), 'Guard', 'Raise it at the last moment to parry'],
      [ja('投', 'glyph'), 'Throw your weapon'],
    ],
  },
};

export function createPanel(a: UIActions, store: Store, b: Buttons, onChange: () => void): Panel {
  const { options } = store;
  let at: Page = 'menu';
  let from: Page | null = null;
  let on = false;
  let opener: HTMLElement | null = null;
  let dev: Device = 'keys';
  let playing = false;

  const changed = () => {
    store.saveOptions();
    a.audioSettings(options);
  };

  // ---------------------------------------------------------------- settings

  type Dial = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
  const slider = (name: string, k: Dial) => {
    const i = h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(options[k] * 100), 'aria-label': name });
    const box = h('span', { class: 'brush-slider field' }, h('i', { class: 'track' }), h('i', { class: 'fill' }), h('i', { class: 'knob' }), i);
    const out = h('output', null);
    const sync = () => {
      box.style.setProperty('--v', String(options[k]));
      text(out, options[k] === 0 ? 'off' : String(Math.round(options[k] * 100)));
    };
    i.addEventListener('input', () => {
      options[k] = Number(i.value) / 100;
      sync();
      changed();
    });
    i.addEventListener('change', () => a.sound('press'));
    sync();
    return h('label', { class: 'dial' }, h('span', { class: 'dial-name' }, name), box, out);
  };
  const pick = <T extends string | number | boolean>(name: string, note: string, items: { v: T; label: string }[], get: () => T, set: (v: T) => void) =>
    h('div', { class: 'dial pick' }, h('span', { class: 'dial-name' }, name, note && h('small', null, note)), b.choice(name, items, get, (v) => (set(v), changed())).el);
  const settings = h('div', { class: 'page' },
    slider('Volume', 'master'), slider('Music', 'music'), slider('Effects', 'sfx'), slider('Announcer', 'voice'), slider('Screen shake', 'shake'),
    pick('Calm flashes', 'Softens the black and white kill frames', [{ v: true, label: 'On' }, { v: false, label: 'Off' }], () => options.calmFlashes, (v) => (options.calmFlashes = v)),
    pick('Ink detail', 'Auto goes low if this device is too slow', [{ v: 'auto' as const, label: 'Auto' }, { v: 'low' as const, label: 'Low' }, { v: 'high' as const, label: 'High' }], () => options.quality, (v) => (options.quality = v)));

  // ---------------------------------------------------------------- controls

  const table = h('dl', { class: 'reference' });
  const devices = b.choice('Show controls for', (['keys', 'pad', 'touch'] as const).map((v) => ({ v, label: REFERENCE[v].name })), () => dev, (v) => {
    dev = v;
    fillTable();
  });
  const fillTable = () => table.replaceChildren(...REFERENCE[dev].rows.flatMap(([k, what, how]) => [h('dt', null, (k as Node).cloneNode(true)), h('dd', null, what, how && h('small', null, how))]));
  const controls = h('div', { class: 'page' }, devices.el, table);

  // ---------------------------------------------------------------- the rest

  const credits = h('div', { class: 'page prose' }, ...creditLines(owed(notes)));
  const menu = h('div', { class: 'page menu-list' },
    b.word('Back to the fight', () => close(), { back: true }), b.word('Controls', () => turn('controls', 'menu')), b.word('Settings', () => turn('settings', 'menu')),
    b.word('Leave the room', () => {
      close();
      a.leave();
    }, { back: true }));

  const pages: Record<Page, HTMLElement> = { menu, settings, controls, credits };
  const headJp = tate('', 'big');
  const headEn = h('h2', null);
  const backBtn = b.word('Back', () => leaf(), { cls: 'quiet', back: true });
  const body = h('div', { class: 'panel-body' }, headEn, ...Object.values(pages));
  const el = h('div', { class: 'panel', inert: true },
    h('div', { class: 'panel-away', onclick: () => (a.sound('back'), close()) }),
    h('div', { class: 'sheet sheet-right', role: 'dialog', 'aria-modal': 'true' }, headJp, body, backBtn));

  function turn(p: Page, parent: Page | null) {
    at = p;
    from = parent;
    for (const k in pages) show(pages[k as Page], k === p);
    text(headJp, HEAD[p][0]);
    text(headEn, HEAD[p][1]);
    attr(el.lastElementChild!, 'aria-label', HEAD[p][1]);
    text(backBtn.firstElementChild!, parent ? 'Back' : playing ? 'Back to the fight' : 'Close');
    show(backBtn, p !== 'menu');
    if (p === 'controls') {
      devices.sync();
      fillTable();
    }
    body.scrollTop = 0;
    if (on) (p === 'credits' ? backBtn : body.querySelector<HTMLElement>('.page:not([hidden]) :is(button, input)'))?.focus({ preventScroll: true });
  }
  function leaf() {
    if (from) turn(from, null);
    else close();
  }
  function close() {
    if (!on) return;
    on = false;
    el.inert = true;
    el.classList.remove('on');
    opener?.focus({ preventScroll: true });
    if (playing) (document.activeElement as HTMLElement | null)?.blur();
    onChange();
  }

  return {
    el, close,
    get on() {
      return on;
    },
    get playing() {
      return playing;
    },
    set playing(v) {
      playing = v;
    },
    open(p) {
      opener = document.activeElement as HTMLElement | null;
      on = true;
      el.inert = false;
      el.classList.add('on');
      turn(p, null);
      onChange();
    },
    back() {
      if (!on) return false;
      a.sound('back');
      leaf();
      return true;
    },
    device(d) {
      if (!on) dev = d;
    },
  };
}

/** These two are owed whether or not anybody wrote them down. */
function owed(md: string): string {
  if (!/kanjivg/i.test(md)) md += '\n\n## Stroke order\n\nEvery brushed character follows stroke data from [KanjiVG](https://kanjivg.tagaini.net), © Ulrich Apel, used and adapted under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).';
  if (!/yuji/i.test(md)) md += '\n\n## Lettering\n\nYuji Syuku and Yuji Boku by Kinuta Font Factory, and Radley by Vernon Adams, under the [SIL Open Font License 1.1](https://openfontlicense.org).';
  return md;
}

/** Enough Markdown for a credits file: headings, bullets, paragraphs, links, emphasis marks dropped. */
function creditLines(md: string): HTMLElement[] {
  const out: HTMLElement[] = [];
  let ul: HTMLElement | null = null;
  let para: string[] = [];
  const inline = (s: string): Kid[] => {
    const kids: Kid[] = [];
    let i = 0;
    for (const m of s.matchAll(/\[([^\]]+)\]\((https?:[^)\s]+)\)|<?(https?:\/\/[^\s>)]+)>?/g)) {
      kids.push(s.slice(i, m.index).replace(/[*`]/g, ''));
      const url = m[2] ?? m[3]!;
      kids.push(h('a', { href: url, target: '_blank', rel: 'noopener' }, m[1] ?? url.replace(/^https?:\/\/(www\.)?/, '')));
      i = m.index + m[0].length;
    }
    kids.push(s.slice(i).replace(/[*`]/g, ''));
    return kids;
  };
  const flush = () => {
    if (para.length) out.push(h('p', null, ...inline(para.join(' '))));
    para = [];
  };
  for (const raw of md.split('\n')) {
    const l = raw.trim();
    const head = /^(#+)\s+(.*)/.exec(l);
    const item = /^[-*]\s+(.*)/.exec(l);
    if (!item && !(ul && /^\s{2,}\S/.test(raw))) ul = null;
    if (head) {
      flush();
      if (head[1]!.length > 1) out.push(h('h3', null, ...inline(head[2]!)));
    } else if (item) {
      flush();
      if (!ul) out.push((ul = h('ul', null)));
      ul.append(h('li', null, ...inline(item[1]!)));
    } else if (ul && l) ul.lastElementChild!.append(' ', ...inline(l).filter((k): k is Node | string => !!k));
    else if (l) para.push(l);
    else flush();
  }
  flush();
  return out;
}
