/** Arrow keys and gamepads move the focus by where things are on the page, not by their order in the source. */

export interface NavHost {
  /** The container that owns navigation now, or null while the game has the controls. */
  scope(): HTMLElement | null;
  first(): void;
  back(): void;
  /** Gamepad menu button. */
  menu(): void;
  /** Called with whatever device was used last. */
  device(d: 'keys' | 'pad' | 'touch'): void;
}

const FOCUSABLE = 'button:not(:disabled), input, a[href]';
const REPEAT_FIRST = 380;
const REPEAT = 130;

export function createNav(root: HTMLElement, host: NavHost): void {
  const reveal = (on: boolean) => root.classList.toggle('keys', on);

  function targets(scope: HTMLElement): HTMLElement[] {
    return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.offsetParent !== null && !e.closest('[inert]') && e.getClientRects().length > 0);
  }

  function step(dx: number, dy: number): boolean {
    const scope = host.scope();
    if (!scope) return false;
    const now = document.activeElement as HTMLElement | null;
    if (!now || !scope.contains(now)) {
      host.first();
      return true;
    }
    const a = now.getBoundingClientRect();
    const ax = a.left + a.width / 2;
    const ay = a.top + a.height / 2;
    let best: HTMLElement | null = null;
    let score = Infinity;
    for (const el of targets(scope)) {
      if (el === now) continue;
      const r = el.getBoundingClientRect();
      // Distance between facing edges along the way we are going, plus how far off that line it is.
      const along = dx ? (dx > 0 ? r.left - a.right : a.left - r.right) : dy > 0 ? r.top - a.bottom : a.top - r.bottom;
      const centre = dx ? (r.left + r.width / 2 - ax) * dx : (r.top + r.height / 2 - ay) * dy;
      if (centre <= 4 || along < -Math.min(dx ? r.width : r.height, dx ? a.width : a.height) * 0.6) continue;
      const lo = dx ? Math.max(r.top, a.top) - Math.min(r.bottom, a.bottom) : Math.max(r.left, a.left) - Math.min(r.right, a.right);
      const off = Math.max(0, lo);
      const drift = Math.abs(dx ? r.top + r.height / 2 - ay : r.left + r.width / 2 - ax);
      const s = Math.max(0, along) + off * 3 + drift * 0.3;
      if (s < score) {
        score = s;
        best = el;
      }
    }
    if (best) {
      best.focus();
      best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    return true;
  }

  const DIR: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  addEventListener('keydown', (e) => {
    host.device('keys');
    if (e.key === 'Tab') return reveal(true);
    const d = DIR[e.key];
    if (!d || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement && d[0] && (t.type === 'range' || t.value)) return;
    if (step(d[0], d[1])) {
      reveal(true);
      e.preventDefault();
    }
  });
  addEventListener('pointerdown', (e) => {
    reveal(false);
    host.device(e.pointerType === 'touch' ? 'touch' : 'keys');
  }, true);
  addEventListener('pointermove', (e) => e.pointerType === 'mouse' && Math.abs(e.movementX) + Math.abs(e.movementY) > 3 && reveal(false), { passive: true });

  // ---------------------------------------------------------------- gamepad

  let polling = false;
  const down = new Map<string, number>();
  function poll(): void {
    const pads = (navigator.getGamepads?.() ?? []).filter((p) => p?.connected && p.mapping === 'standard');
    if (!pads.length) {
      polling = false;
      return;
    }
    requestAnimationFrame(poll);
    const now = performance.now();
    const hit = (id: string, on: boolean, repeat: boolean): boolean => {
      const at = down.get(id);
      if (!on) {
        down.delete(id);
        return false;
      }
      if (at === undefined) {
        down.set(id, now + REPEAT_FIRST);
        return true;
      }
      if (!repeat || now < at) return false;
      down.set(id, now + REPEAT);
      return true;
    };
    const b = (i: number) => pads.some((p) => p!.buttons[i]?.pressed);
    const ax = (i: number) => pads.reduce((m, p) => (Math.abs(p!.axes[i] ?? 0) > Math.abs(m) ? p!.axes[i]! : m), 0);
    if (hit('menu', b(9), false)) {
      host.device('pad');
      host.menu();
      reveal(true);
    }
    // Keep tracking while the game has the pad, so a held button does not fire the moment a menu opens.
    const l = hit('l', b(14) || ax(0) < -0.6, true);
    const r = hit('r', b(15) || ax(0) > 0.6, true);
    const u = hit('u', b(12) || ax(1) < -0.6, true);
    const d = hit('d', b(13) || ax(1) > 0.6, true);
    const ok = hit('ok', b(0), false);
    const no = hit('no', b(1), false);
    if (!(l || r || u || d || ok || no)) return;
    host.device('pad');
    const scope = host.scope();
    if (!scope) return;
    reveal(true);
    const t = document.activeElement as HTMLElement | null;
    if (t instanceof HTMLInputElement && t.type === 'range' && (l || r)) {
      t.value = String(Number(t.value) + (r ? 5 : -5));
      t.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (l || r || u || d) step(l ? -1 : r ? 1 : 0, u ? -1 : d ? 1 : 0);
    if (ok) {
      if (t && scope.contains(t)) t.click();
      else host.first();
    }
    if (no) host.back();
  }
  const wake = () => {
    if (polling) return;
    polling = true;
    requestAnimationFrame(poll);
  };
  addEventListener('gamepadconnected', wake);
  if ((navigator.getGamepads?.() ?? []).some(Boolean)) wake();
}
