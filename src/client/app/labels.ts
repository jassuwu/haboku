/** DOM text pinned to the arena: name tags, and the caption that introduces a stage. */
import { MAX_PLAYERS } from '../../shared/constants.ts';
import { PIGMENTS } from '../../shared/identity.ts';
import type { LevelDef } from '../../shared/levels/types.ts';
import { Phase, type RoomInfo, type World } from '../../shared/types.ts';
import type { Actors } from '../fighter/api.ts';
import type { InkRenderer } from '../gfx/api.ts';

export interface Labels {
  update(w: World, room: RoomInfo, r: InkRenderer, actors: Actors, show: boolean): void;
  caption(level: LevelDef | null): void;
  /** One line at the foot of the sheet: how you went out, who took the round. */
  note(line: string): void;
}

export function createLabels(root: HTMLElement): Labels {
  const box = document.createElement('div');
  box.className = 'app-labels';
  const tags = Array.from({ length: MAX_PLAYERS }, (_, i) => {
    const el = document.createElement('span');
    el.className = 'app-tag';
    el.style.color = '#' + (PIGMENTS[i]?.deep ?? 0).toString(16).padStart(6, '0');
    box.append(el);
    return { el, text: '', on: false };
  });
  const cap = document.createElement('div');
  cap.className = 'app-caption';
  box.append(cap);
  const foot = document.createElement('p');
  foot.className = 'app-note';
  foot.setAttribute('role', 'status');
  box.append(foot);
  let said = '';
  root.append(box);

  return {
    update(w, room, r, actors, show) {
      const visible = show && (w.phase === Phase.Lobby || (w.phase === Phase.Intro && w.phaseT > 35) || (w.phase === Phase.Fight && w.phaseT < 100));
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const t = tags[i]!;
        const p = w.players[i];
        const m = room.members.find((m) => m.slot === i);
        const on = visible && !!p?.active && !!p.alive && !!m;
        if (on !== t.on) {
          t.on = on;
          t.el.classList.toggle('on', on);
        }
        if (!on || !m) continue;
        if (m.name !== t.text) t.el.textContent = t.text = m.name;
        const h = actors.anchor(i, 'head');
        const s = r.toScreen(h.x, h.y - 40);
        t.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
      }
    },
    note(line) {
      if (line === said) return;
      said = line;
      // Keep the old words while they fade.
      if (line) foot.textContent = line;
      foot.classList.toggle('on', !!line);
    },
    caption(l) {
      cap.classList.toggle('on', !!l);
      if (!l) return;
      const lines = l.haiku.en.map((t) => `<span>${t.replace(/[<&]/g, '')}</span>`).join('');
      cap.innerHTML = `<b>${l.romaji}</b><i>${l.meaning}</i><p>${lines}</p>`;
    },
  };
}
