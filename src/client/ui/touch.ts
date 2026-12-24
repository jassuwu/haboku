/**
 * Thumbs. The left half of the screen is a stick that appears wherever the thumb lands; the right half aims,
 * and attacks once the drag is long enough to be meant. Jump, guard and throw curl around the resting place of
 * the right thumb, low in the corner, so the arena keeps the middle. Every finger is tracked by pointer id, so all of it works at the same time.
 */
import { Btn } from '../../shared/types.ts';
import { h, ja } from './dom.ts';

export interface Touch {
  el: HTMLElement;
  read(): { buttons: number; aim: number | null };
  reset(): void;
  /** CSS pixels the resting controls take from the left edge, the right edge and the bottom. */
  covers(): { left: number; right: number; up: number };
}

/** CSS pixels. */
const REACH = 46;
/** Radius of the drawn ring, as in ui.css. */
const RING = 42;
const DEAD = 12;
const ATTACK_AT = 30;
/** A tap still has to be seen by at least two ticks of the simulation. */
const TAP_MS = 60;

interface Stick {
  el: HTMLElement;
  id: number;
  x0: number;
  y0: number;
  x: number;
  y: number;
}

export function createTouch(): Touch {
  const stick = (cls: string): Stick => ({ el: h('div', { class: `stick ${cls}` }, h('i', { class: 'ring' }), h('i', { class: 'thumb' })), id: -1, x0: 0, y0: 0, x: 0, y: 0 });
  const move = stick('stick-move');
  const aim = stick('stick-aim');
  const left = h('div', { class: 'zone zone-left' }, move.el);
  const right = h('div', { class: 'zone zone-right' }, aim.el);
  let held = 0;
  let tapUntil = 0;
  let angle: number | null = null;
  let home = 0;
  const out: { buttons: number; aim: number | null } = { buttons: 0, aim: null };

  const place = (s: Stick, e: PointerEvent, down: boolean) => {
    if (down) {
      s.x0 = e.clientX;
      s.y0 = e.clientY;
      s.el.style.setProperty('--x', `${s.x0}px`);
      s.el.style.setProperty('--y', `${s.y0}px`);
      s.el.classList.add('down');
    }
    let dx = e.clientX - s.x0;
    let dy = e.clientY - s.y0;
    const d = Math.hypot(dx, dy);
    if (d > REACH * 1.5) {
      // Drag the whole stick along, so turning around never means travelling all the way back.
      const k = 1 - (REACH * 1.5) / d;
      s.x0 += dx * k;
      s.y0 += dy * k;
      s.el.style.setProperty('--x', `${s.x0}px`);
      s.el.style.setProperty('--y', `${s.y0}px`);
      dx = e.clientX - s.x0;
      dy = e.clientY - s.y0;
    }
    s.x = dx;
    s.y = dy;
    const r = Math.min(1, REACH / Math.max(1, Math.hypot(dx, dy)));
    s.el.style.setProperty('--dx', `${(dx * r).toFixed(1)}px`);
    s.el.style.setProperty('--dy', `${(dy * r).toFixed(1)}px`);
  };
  const lift = (s: Stick) => {
    s.id = -1;
    s.x = s.y = 0;
    s.el.classList.remove('down', 'live');
    // Back to its corner: left where the thumb was, it would lie over the arena for the rest of the fight.
    s.el.style.removeProperty('--x');
    s.el.style.removeProperty('--y');
    s.el.style.setProperty('--dx', '0px');
    s.el.style.setProperty('--dy', '0px');
  };

  const track = (zone: HTMLElement, s: Stick, released?: () => void) => {
    zone.addEventListener('pointerdown', (e) => {
      if (s.id !== -1) return;
      e.preventDefault();
      s.id = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      place(s, e, true);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.id) return;
      place(s, e, false);
      if (s === aim) s.el.classList.toggle('live', Math.hypot(s.x, s.y) > ATTACK_AT);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== s.id) return;
      if (e.type === 'pointerup') released?.();
      lift(s);
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  };
  track(left, move);
  track(right, aim, () => {
    if (Math.hypot(aim.x, aim.y) < DEAD) tapUntil = performance.now() + TAP_MS;
  });

  const press = (glyph: string, label: string, bit: number, cls: string) => {
    const b = h('div', { class: `pad ${cls}`, role: 'button', 'aria-label': label }, h('i', { class: 'ring' }), h('span', null, ja(glyph), h('small', null, label)));
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      b.setPointerCapture(e.pointerId);
      held |= bit;
      b.classList.add('down');
    });
    const up = () => {
      held &= ~bit;
      b.classList.remove('down');
    };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    return b;
  };

  const pads = [press('跳', 'Jump', Btn.Jump, 'pad-jump'), press('守', 'Guard', Btn.Block, 'pad-guard'), press('投', 'Throw', Btn.Throw, 'pad-throw')];
  const el = h('div', { class: 'touch', hidden: true }, left, right,
    ...pads);
  // iOS shows a magnifier and selects text on long presses unless the touch itself is refused.
  el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

  return {
    el,
    read() {
      let b = held;
      if (move.id !== -1) {
        if (move.x < -DEAD) b |= Btn.Left;
        else if (move.x > DEAD) b |= Btn.Right;
        // Steep pushes only: running must never turn into hopping.
        if (move.y < -REACH * 0.62 && -move.y > Math.abs(move.x) * 0.75) b |= Btn.Jump;
        if (move.y > REACH * 0.62 && move.y > Math.abs(move.x) * 1.1) b |= Btn.Down;
      }
      const d = aim.id === -1 ? 0 : Math.hypot(aim.x, aim.y);
      if (d > DEAD) angle = Math.atan2(aim.y, aim.x);
      else if (aim.id === -1) angle = null;
      if (d > ATTACK_AT || performance.now() < tapUntil) b |= Btn.Attack;
      out.buttons = b;
      out.aim = angle;
      return out;
    },
    covers() {
      // The stick is only at home while nobody is holding it; the pads never move.
      if (move.id === -1) home = move.el.getBoundingClientRect().left + RING;
      return { left: home, right: el.clientWidth - Math.min(...pads.map((p) => p.offsetLeft)), up: el.clientHeight - Math.min(...pads.map((p) => p.offsetTop)) };
    },
    reset() {
      held = 0;
      angle = null;
      lift(move);
      lift(aim);
      for (const p of pads) p.classList.remove('down');
    },
  };
}
