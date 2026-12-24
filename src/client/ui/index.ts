/** All of the DOM. One root, a few screens that come and go, and the per-frame HUD. */
import './ui.css';
import { Phase, type RoomInfo, type World } from '../../shared/types.ts';
import type { NetStats } from '../net/api.ts';
import type { CreateUI, Screen, UI, UIActions } from './api.ts';
import { paintMarks } from './brush.ts';
import { h, makeButtons, show, tate, text } from './dom.ts';
import { createHud } from './hud.ts';
import { createLobby } from './lobby.ts';
import { createNav } from './nav.ts';
import { createPanel, type Device, type Page } from './panel.ts';
import { createResults } from './results.ts';
import { isTouch, openStore } from './store.ts';
import { createTitle } from './title.ts';
import { createTouch } from './touch.ts';

export { EMOTES } from './api.ts';

export const createUI: CreateUI = (root: HTMLElement, a: UIActions): UI => {
  const store = openStore();
  const b = makeButtons((k) => a.sound(k));
  const painted = () => root.classList.add('painted');
  void paintMarks((name, url) => root.style.setProperty(`--${name}`, url)).then(painted);
  // Never keep the menu waiting for its own decoration.
  setTimeout(painted, 700);

  let screen: Screen = 'title';
  let phase = -1;
  let info: RoomInfo | null = null;
  let me = -1;
  let device: Device = isTouch() ? 'touch' : 'keys';

  // ---------------------------------------------------------------- parts

  const openPanel = (p: Page) => {
    a.sound('press');
    touch.reset();
    panel.open(p);
  };
  const title = createTitle(a, store, b, openPanel);
  const panel = createPanel(a, store, b, () => layers());
  const results = createResults(a, b);
  const hud = createHud(a, store, b, () => openPanel('menu'));
  const lobby = createLobby(a, b, (m) => ui.toast(m), () => openPanel('menu'));
  const touch = createTouch();
  const slips = h('div', { class: 'slips', role: 'status', 'aria-live': 'polite' });
  const waitText = h('p', { class: 'lead' });
  // Losing the line in the middle of a game must not throw away the page you were on.
  const waiting = h('div', { class: 'hold', hidden: true, role: 'status' }, h('div', { class: 'note' }, h('i', { class: 'turning' }), h('div', null, waitText, b.word('Leave the room', () => a.leave(), { back: true }))));
  let sideways = false;
  const turnHint = h('div', { class: 'hold', hidden: true }, h('div', { class: 'note' }, tate('横向きに', 'big'), h('div', null, h('p', { class: 'lead' }, 'Turn your phone sideways. The paper is wide.'), b.word('Play like this', () => {
    sideways = true;
    layers();
  }))));
  root.classList.add('ui');
  root.append(touch.el, hud.el, lobby.el, results.el, title.el, waiting, turnHint, panel.el, slips);

  // ---------------------------------------------------------------- what is on the page

  const upright = matchMedia('(orientation: portrait) and (pointer: coarse) and (max-width: 900px)');
  upright.addEventListener('change', () => layers());

  function layers() {
    const inRoom = screen === 'playing' || (screen === 'connecting' && !!info);
    const over = results.on;
    show(title.el, !inRoom);
    show(hud.el, inRoom && !over && phase > Phase.Lobby);
    lobby.el.classList.toggle('on', inRoom && !over && phase === Phase.Lobby);
    lobby.el.inert = !(inRoom && !over && phase === Phase.Lobby);
    show(waiting, screen === 'connecting' && inRoom);
    const portrait = upright.matches && inRoom && !over && !sideways && phase !== Phase.Lobby;
    show(turnHint, portrait);
    const thumbs = inRoom && !over && !panel.on && !portrait && device === 'touch' && me >= 0;
    if (touch.el.hidden === thumbs) {
      show(touch.el, thumbs);
      touch.reset();
    }
    root.dataset['screen'] = inRoom ? (over ? 'results' : phase === Phase.Lobby ? 'lobby' : 'fight') : 'title';
    root.classList.toggle('thumbs', thumbs);
    insetsStale = true;
    panel.playing = inRoom;
  }

  const insets = { left: 0, top: 0, right: 0, bottom: 0 };
  let insetsStale = true;
  function measure() {
    insetsStale = false;
    insets.left = insets.top = insets.right = insets.bottom = 0;
    const at = root.dataset['screen'];
    // Transforms do not count: a sheet that is still sliding in is measured where it will come to rest.
    if (at === 'title') insets.bottom = title.sheet.offsetHeight + 14;
    else if (at === 'lobby') {
      const { offsetWidth: w, offsetHeight: hh } = lobby.el;
      if (hh < root.clientHeight * 0.6) insets.top = hh + 14;
      else if (w < root.clientWidth * 0.6) insets.left = w + 14;
    }
    if (!touch.el.hidden) {
      const t = touch.covers();
      // Upright there is height to spare and no width at all.
      if (root.clientHeight > root.clientWidth) insets.bottom = Math.max(insets.bottom, t.up);
      else {
        insets.left = Math.max(insets.left, t.left);
        insets.right = t.right;
      }
    }
  }
  addEventListener('resize', () => (insetsStale = true));

  const inLobby = () => root.dataset['screen'] === 'lobby';
  const scope = (): HTMLElement | null => {
    if (panel.on) return panel.el;
    if (results.on) return results.scope();
    if (!title.el.hidden) return title.el;
    if (!waiting.hidden) return waiting;
    if (!turnHint.hidden) return turnHint;
    // In the lobby the keys belong to your fighter until you step onto the strip with Tab or the pad.
    return inLobby() && lobby.el.contains(document.activeElement) ? lobby.el : null;
  };
  const back = () => {
    if (panel.back() || results.back() || (!title.el.hidden && title.back())) return;
    if (lobby.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    else if (screen === 'playing' && !results.on) openPanel('menu');
  };
  createNav(root, {
    scope,
    first: () => (panel.on ? panel.el.querySelector<HTMLElement>('.page:not([hidden]) :is(button, input)')?.focus() : results.on ? results.focusFirst() : title.el.hidden ? scope()?.querySelector('button')?.focus() : title.focusFirst()),
    back,
    menu() {
      if (panel.on) panel.close();
      else if (inLobby()) lobby.focus();
      else if (screen === 'playing' && !results.on) openPanel('menu');
    },
    device(d) {
      if (d === device) return;
      // A finger on a laptop that also has a mouse should not flip the whole page back and forth.
      if (device === 'touch' && d === 'keys' && isTouch()) return;
      device = d;
      panel.device(d);
      root.dataset['device'] = d;
      layers();
    },
  });
  panel.device(device);
  root.dataset['device'] = device;

  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const t = e.target;
      if (t instanceof HTMLInputElement && t.type === 'text') t.blur();
      else back();
    } else if (e.key === 'Enter' && inLobby() && !panel.on && document.activeElement === document.body) lobby.primary();
  });
  // A clicked button keeps focus, and then Space jumps *and* presses it again. Give the keys back to the fighter.
  root.addEventListener('click', (e) => {
    if (e.detail > 0 && screen === 'playing' && !panel.on && !results.on) (document.activeElement as HTMLElement | null)?.blur();
  });

  const ui: UI = {
    profile: store.profile,
    options: store.options,
    show(s, detail) {
      screen = s;
      if (s === 'title') {
        info = null;
        phase = -1;
        results.set(null);
        panel.close();
        title.home();
      } else if (s === 'connecting') {
        if (info) text(waitText, detail || 'The line dropped. Getting you back in.');
        else title.view('wait', detail);
      } else if (phase < 0) phase = Phase.Lobby;
      layers();
      if (s === 'playing') title.arrived();
      if (s === 'playing') (document.activeElement as HTMLElement | null)?.blur();
    },
    error(message) {
      ui.show('title');
      title.view('error', message);
      a.sound('error');
    },
    toast(message) {
      const slip = h('p', { class: 'slip' }, message);
      slips.append(slip);
      while (slips.childElementCount > 3) slips.firstElementChild!.remove();
      setTimeout(() => slip.classList.add('going'), 2600 + message.length * 28);
      setTimeout(() => slip.remove(), 3000 + message.length * 28);
    },
    room(r, mySlot) {
      info = r;
      me = mySlot;
      lobby.room(r, mySlot);
      insetsStale = true;
      hud.room(r, mySlot);
      results.room(r);
      layers();
    },
    hud(w: World, mySlot: number, stats: NetStats) {
      if (w.phase !== phase || mySlot !== me) {
        phase = w.phase;
        me = mySlot;
        layers();
      }
      if (phase !== Phase.Lobby && !hud.el.hidden) hud.update(w, mySlot, stats);
    },
    results(o) {
      const was = results.on;
      results.set(o);
      if (was === results.on) return;
      layers();
      if (results.on) {
        panel.close();
        results.focusFirst();
      }
    },
    emote: (slot, n) => hud.emote(slot, n),
    get insets() {
      if (insetsStale) measure();
      return insets;
    },
    touch: () => (touch.el.hidden ? null : touch.read()),
    get capturing() {
      return scope() !== null || document.activeElement instanceof HTMLInputElement;
    },
  };

  layers();
  if (!isTouch()) title.focusFirst();
  return ui;
};
