/** The game client: one canvas, one session at a time, one loop. */
import './app.css';
import { ARENA_H, ARENA_W } from '../../shared/constants.ts';
import { LEVELS, levelIndex } from '../../shared/levels/index.ts';
import { INTRO_TICKS } from '../../shared/sim/tuning.ts';
import { Phase, type Profile } from '../../shared/types.ts';
import { createAudio } from '../audio/index.ts';
import { createActors } from '../fighter/index.ts';
import { createInk } from '../gfx/index.ts';
import type { Session } from '../net/api.ts';
import { net } from '../net/index.ts';
import { createStage } from '../stage/index.ts';
import type { Settings, UI, UIActions } from '../ui/api.ts';
import { createUI } from '../ui/index.ts';
import { createCamera } from './camera.ts';
import { createDirector } from './director.ts';
import { createGallery } from './gallery.ts';
import { createInput } from './input.ts';
import { createLabels } from './labels.ts';
import { createPace } from './pace.ts';

const NO_INSETS = { left: 0, top: 0, right: 0, bottom: 0 };
const TITLE_LEVEL = Math.max(0, LEVELS.findIndex((l) => l.pool === 'title'));

export function startApp(canvas: HTMLCanvasElement, root: HTMLElement) {
  const ink = createInk(canvas);
  const audio = createAudio();
  const actors = createActors();
  const stage = createStage();
  const camera = createCamera();
  const gallery = createGallery();
  const pace = createPace();
  let ui: UI;
  const director = createDirector({ r: ink, audio, actors, camera, calm: () => ui.options.calmFlashes, note: (line) => labels.note(line) });

  let session: Session;
  let mode: 'title' | 'play' = 'title';
  /** Bumped on every connection attempt, so a slow join cannot hijack a newer choice. */
  let attempt = 0;
  let offs: (() => void)[] = [];
  let lastProfile: Profile | null = null;
  let practice: { bots: number; skill: number } | null = null;

  // What the picture currently shows, to notice changes however they arrive.
  let seenRound = -1;
  let seenPhase = -1;
  let seenLevel = -1;
  let captured = false;
  let resultsShown = false;
  let lastEmote = 0;
  /** Ink detail as chosen in the settings. */
  let wish: Settings['quality'] | null = null;

  // -------------------------------------------------------------- sessions

  function use(next: Session, m: 'title' | 'play') {
    for (const off of offs) off();
    offs = [];
    session?.leave();
    session = next;
    mode = m;
    seenRound = seenPhase = seenLevel = -1;
    captured = resultsShown = false;
    director.reset();
    director.quiet = m === 'title';
    actors.reset();
    labels.caption(null);
    ui.results(null);
    camera.cut();
    if (m === 'play') {
      gallery.clear();
      offs.push(
        next.on('room', (info) => ui.room(info, next.slot)),
        next.on('emote', (e) => {
          director.emote(e.slot, e.emote);
          ui.emote(e.slot, e.emote);
        }),
        next.on('closed', (e) => {
          goTitle();
          ui.error(e.reason);
        }),
        next.on('reconnecting', () => ui.toast('Connection lost. Trying again…')),
        next.on('reconnected', () => ui.toast('Back in the room.')),
      );
      ui.show('playing');
      ui.room(next.room, next.slot);
    } else {
      ui.show('title');
    }
  }

  function goTitle() {
    attempt++;
    practice = null;
    if (location.pathname !== '/') history.replaceState(null, '', '/');
    use(net.local({ profile: null, bots: [{ skill: 1 }, { skill: 1 }, { skill: 2 }, { skill: 1 }], level: TITLE_LEVEL, autostart: true, target: 99 }), 'title');
  }

  async function connect(p: Profile, label: string, open: () => Promise<Session>) {
    const mine = ++attempt;
    lastProfile = p;
    void audio.unlock();
    ui.show('connecting', label);
    try {
      const s = await open();
      if (mine !== attempt) return s.leave();
      practice = null;
      use(s, 'play');
      history.replaceState(null, '', '/r/' + s.room.code);
      audio.voice('welcome');
    } catch (err) {
      if (mine !== attempt) return;
      ui.show('title');
      ui.error(err instanceof Error && err.message ? err.message : 'Could not reach the server. Try again in a moment.');
    }
  }

  function startPractice(p: Profile, bots: number, skill: number, target = 5) {
    attempt++;
    lastProfile = p;
    practice = { bots, skill };
    void audio.unlock();
    use(net.local({ profile: p, bots: Array.from({ length: bots }, () => ({ skill })), autostart: true, target }), 'play');
  }

  const actions: UIActions = {
    create: (p) => connect(p, 'Opening a room', () => net.create(p, {})),
    join: (p, code) => connect(p, `Looking for room ${code}`, () => net.join(p, code)),
    quick: (p) => connect(p, 'Finding a fight', () => net.quick(p)),
    practice: startPractice,
    leave: goTitle,
    ready: (v) => session.setReady(v),
    start: () => session.start(),
    addBot: (k) => session.addBot(k),
    kick: (s) => session.kick(s),
    settings: (s) => session.setSettings(s),
    emote: (n) => session.emote(n),
    rematch: () => {
      if (practice && lastProfile) startPractice(lastProfile, practice.bots, practice.skill);
      else session.start();
    },
    savePainting: (i) => gallery.save(i),
    sharePainting: (i) => void gallery.share(i).then((said) => said && ui.toast(said)),
    audioSettings: (s) => {
      audio.volumes(s);
      detail(s.quality);
    },
    sound: (k) => audio.play(k === 'stamp' ? 'stamp' : (`ui_${k}` as const), { gain: k === 'hover' ? 0.35 : 0.8 }),
  };
  ui = createUI(root, actions);
  const labels = createLabels(root);
  const input = createInput(canvas, () => ui.capturing);
  audio.volumes(ui.options);
  detail(ui.options.quality);

  let greeted = false;
  const wake = () => {
    void audio.unlock();
    if (greeted) return;
    greeted = true;
    // Say the name of the game, unless that first press already took us somewhere.
    setTimeout(() => mode === 'title' && audio.voice('title'), 700);
  };
  for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) addEventListener(ev, wake, { passive: true });
  addEventListener('resize', () => {
    ink.resize();
    pace.rest();
  });

  // -------------------------------------------------------------- frame

  /** What the player asked for. Volume sliders come through here too, so only act on a change. */
  function detail(q: Settings['quality']) {
    if (q === wish) return;
    wish = q;
    pace.restart();
    ink.quality = q === 'low' ? 'low' : 'high';
  }

  function written(): number {
    const w = session.view;
    if (w.phase !== Phase.Intro) return 1;
    // Finish a beat early so everyone sees the whole character before the call.
    return Math.min(1, Math.max(0, (w.phaseT - 6) / (INTRO_TICKS - 26)));
  }

  function onChange() {
    const w = session.view;
    const lobbyAgain = w.phase === Phase.Lobby && seenPhase !== Phase.Lobby;
    if (w.round !== seenRound || w.level !== seenLevel || lobbyAgain) {
      const first = seenRound < 0;
      actors.reset();
      ink.newPaper(first ? 'cut' : 'pull');
      ink.setTone({ dark: LEVELS[w.level]?.pool === 'final' ? 0.16 : 0, warm: 0 });
      stage.enter(ink, w);
      camera.cut();
      pace.rest();
      captured = false;
      if (w.round === 1 && w.phase === Phase.Intro && !first) gallery.clear();
    }
    if (w.phase !== Phase.MatchEnd && resultsShown) {
      resultsShown = false;
      ui.results(null);
    }
    labels.caption(mode === 'play' && w.phase === Phase.Intro ? (LEVELS[w.level] ?? null) : null);
    director.onPhase(w, session.slot, session.room);
    seenRound = w.round;
    seenLevel = w.level;
    seenPhase = w.phase;
  }

  let brushGate = 0;
  let last = performance.now();
  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    if (wish === 'auto') {
      const q = pace.frame(now - last, mode === 'title' || session.view.phase !== Phase.Fight);
      if (q) ink.quality = q;
    }
    last = now;
    const time = now / 1000;

    const me = session.slot;
    if (mode === 'play' && me >= 0) {
      const h = actors.anchor(me, 'chest');
      const f = input.sample(now, ink.toScreen(h.x, h.y), ui.touch());
      session.setInput(f.buttons, f.aim);
      const em = input.takeEmote();
      if (em >= 0 && now - lastEmote > 600) {
        lastEmote = now;
        session.emote(em);
      }
    } else input.takeEmote();

    // Nobody else is waiting in a practice match, so an open menu stops it.
    const paused = mode === 'play' && session.kind === 'local' && ui.capturing && session.view.phase !== Phase.MatchEnd;
    if (!paused) session.update(now);
    const w = session.view;
    if (w.round !== seenRound || w.phase !== seenPhase || w.level !== seenLevel) onChange();

    actors.update(w, dt, time);
    for (const e of session.takeEvents()) {
      actors.onEvent(e, w);
      stage.onEvent(e, w, ink);
      director.onEvent(e, w, me);
    }
    stage.update(w, dt, time);
    camera.update(w, ink.width, ink.height, dt, mode, ui.insets ?? NO_INSETS);
    if (!paused) director.update(w, me, dt);

    const k = written();
    if (w.phase === Phase.Intro) {
      const tip = stage.brushTip(w, k);
      const drawing = tip !== null && (tip.down ?? 1) > 0;
      const pan = tip ? Math.max(-0.7, Math.min(0.7, (tip.x - ARENA_W / 2) / (ARENA_W / 2))) : 0;
      audio.loop('paint', 'writing', drawing, { pan, gain: mode === 'title' ? 0.12 : 0.7, rate: 0.85 });
      if (drawing && brushGate <= 0) {
        brushGate = 0.32;
        audio.play('brush_stroke', { pan, gain: mode === 'title' ? 0.1 : 0.55 });
      }
      brushGate -= dt;
    }

    ink.begin(camera.cam, time, dt);
    stage.draw(ink, w, k);
    actors.draw(ink, w);
    director.draw(w, me);
    ink.end();

    labels.update(w, session.room, ink, actors, mode === 'play');
    if (mode === 'play') {
      ui.hud(w, me, session.stats);
      // The painting is finished once the seal is on it.
      if (w.phase === Phase.RoundEnd && !captured && w.phaseT > 120) {
        captured = true;
        const by = session.room.members.find((m) => m.slot === w.winner)?.name ?? null;
        void gallery.capture(ink, w, by, (r) => {
          stage.draw(r, w, 1);
          actors.draw(r, w);
        });
      }
      if (w.phase === Phase.MatchEnd && !resultsShown && w.phaseT > 50) {
        resultsShown = true;
        ui.results({
          room: session.room,
          world: w,
          mySlot: me,
          paintings: gallery.cards,
          canRematch: session.kind === 'local' || session.room.host === me,
        });
      }
    }
  }

  goTitle();
  // A shared link lands on the title with the room already filled in; the UI reads the URL itself.
  requestAnimationFrame(frame);

  // Handles for tests and for the curious.
  return {
    get session() {
      return session;
    },
    ink,
    audio,
    ui,
    actions,
    levels: LEVELS,
    levelIndex,
    center: [ARENA_W / 2, ARENA_H / 2],
  };
}
