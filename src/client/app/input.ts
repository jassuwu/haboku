/** Keyboard, mouse, gamepad and touch, folded into one (buttons, aim) pair per frame. */
import { Btn } from '../../shared/types.ts';

const KEYS: Record<string, number> = {
  KeyA: Btn.Left,
  ArrowLeft: Btn.Left,
  KeyD: Btn.Right,
  ArrowRight: Btn.Right,
  KeyW: Btn.Jump,
  ArrowUp: Btn.Jump,
  Space: Btn.Jump,
  KeyS: Btn.Down,
  ArrowDown: Btn.Down,
  KeyJ: Btn.Attack,
  KeyK: Btn.Block,
  ShiftLeft: Btn.Block,
  KeyE: Btn.Throw,
  KeyF: Btn.Throw,
  KeyQ: Btn.Throw,
};

/** A press shorter than this is stretched, so a tap between two ticks still counts. */
const MIN_PRESS_MS = 24;

export type Device = 'mouse' | 'pad' | 'touch';

export interface InputFrame {
  buttons: number;
  aim: number;
}

export interface InputSource {
  /** `origin` is the local fighter's chest in CSS pixels. */
  sample(now: number, origin: { x: number; y: number }, touch: { buttons: number; aim: number | null } | null): InputFrame;
  readonly device: Device;
  /** Emote keys pressed since last asked, or -1. */
  takeEmote(): number;
}

export function createInput(canvas: HTMLElement, blocked: () => boolean): InputSource {
  const held = new Map<string, number>(); // source -> bit
  const until = new Map<number, number>(); // bit -> time it must stay down until
  let mx = innerWidth / 2;
  let my = innerHeight / 2;
  let aim = 0;
  let device: Device = 'mouse';
  let emote = -1;
  const pads: { emote: boolean } = { emote: false };

  const press = (src: string, bit: number) => {
    held.set(src, bit);
    until.set(bit, performance.now() + MIN_PRESS_MS);
  };

  addEventListener('keydown', (e) => {
    if (blocked() || e.metaKey || e.ctrlKey || e.altKey) return;
    const bit = KEYS[e.code];
    if (bit !== undefined) {
      e.preventDefault();
      if (!e.repeat) press(e.code, bit);
      device = 'mouse';
    } else if (/^Digit[1-4]$/.test(e.code) && !e.repeat) {
      emote = Number(e.code[5]) - 1;
    }
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => held.clear());
  document.addEventListener('visibilitychange', () => document.hidden && held.clear());

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    mx = e.clientX;
    my = e.clientY;
    device = 'mouse';
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || blocked()) return;
    mx = e.clientX;
    my = e.clientY;
    if (e.button === 0) press('m0', Btn.Attack);
    if (e.button === 2) press('m2', Btn.Block);
    if (e.button === 1) press('m1', Btn.Throw);
    if (e.button === 1) e.preventDefault();
    // A click on the arena must take focus back from any menu button.
    (document.activeElement as HTMLElement | null)?.blur?.();
  });
  addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') held.delete('m' + e.button);
  });
  addEventListener('contextmenu', (e) => e.preventDefault());

  const pollPad = (origin: { x: number; y: number }): number => {
    let bits = 0;
    for (const p of navigator.getGamepads?.() ?? []) {
      if (!p || p.mapping !== 'standard') continue;
      const b = (i: number) => (p.buttons[i]?.value ?? 0) > 0.35;
      const [lx = 0, ly = 0, rx = 0, ry = 0] = p.axes;
      let any = false;
      const on = (c: boolean, bit: number) => {
        if (c) {
          bits |= bit;
          any = true;
        }
      };
      on(lx < -0.35 || b(14), Btn.Left);
      on(lx > 0.35 || b(15), Btn.Right);
      on(ly > 0.6 || b(13), Btn.Down);
      on(b(0) || b(4), Btn.Jump);
      on(b(7) || b(2), Btn.Attack);
      on(b(6) || b(5), Btn.Block);
      on(b(1) || b(3), Btn.Throw);
      if (Math.hypot(rx, ry) > 0.35) {
        aim = Math.atan2(ry, rx);
        device = 'pad';
      } else if (any) {
        device = 'pad';
        // No right stick: aim where the left one points.
        if (Math.hypot(lx, ly) > 0.4) aim = Math.atan2(Math.abs(ly) < 0.35 ? 0 : ly, lx);
      }
      if (any) void origin;
      const em = b(8) || b(11);
      if (em && !pads.emote) emote = Math.floor(Math.random() * 4);
      pads.emote = em;
    }
    return bits;
  };

  return {
    get device() {
      return device;
    },
    sample(now, origin, touch) {
      let buttons = 0;
      if (!blocked()) {
        for (const bit of held.values()) buttons |= bit;
        for (const [bit, t] of until) if (t > now) buttons |= bit;
      }
      if (!blocked()) buttons |= pollPad(origin);
      if (touch) {
        if (touch.buttons || touch.aim !== null) device = 'touch';
        buttons |= touch.buttons;
        if (touch.aim !== null) aim = touch.aim;
        else if (device === 'touch') {
          if (buttons & Btn.Left) aim = Math.PI;
          else if (buttons & Btn.Right) aim = 0;
        }
      }
      if (device === 'mouse') aim = Math.atan2(my - origin.y, mx - origin.x);
      return { buttons, aim };
    },
    takeEmote() {
      const e = emote;
      emote = -1;
      return e;
    },
  };
}
