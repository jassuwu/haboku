/**
 * Runs the simulation ahead of the server, and again whenever the server says how it really went.
 * Frames are counted from the server's first tick; world N is the state after N steps.
 */
import { MAX_PLAYERS } from '../../shared/constants.ts';
import type { Sim } from '../../shared/sim/api.ts';
import { Phase, type Input, type SimEvent, type World } from '../../shared/types.ts';

const RING = 256;

export class Predictor {
  readonly prev: World;
  readonly cur: World;
  /** Steps in `cur`. */
  frame = 0;
  /** Steps in the last confirmed world. */
  base = 0;
  /**
   * The next step would turn the page to a new round. The server picks the stage with dice we
   * may have rolled differently, so wait for it rather than flash the wrong one.
   */
  held = false;
  me = -1;

  private sim: Sim;
  private tag = new Int32Array(RING).fill(-1);
  private buttons = new Uint8Array(RING);
  private aim = new Float64Array(RING);
  private inputs: Input[] = Array.from({ length: MAX_PLAYERS }, () => ({ buttons: 0, aim: 0 }));
  private events: SimEvent[] = [];
  private onStep: (events: readonly SimEvent[], frame: number) => void;

  constructor(sim: Sim, like: World, onStep: (events: readonly SimEvent[], frame: number) => void) {
    this.sim = sim;
    this.prev = sim.cloneWorld(like);
    this.cur = sim.cloneWorld(like);
    this.onStep = onStep;
  }

  /** What the local player holds during step `frame`. */
  setInput(frame: number, buttons: number, aim: number): void {
    const i = frame % RING;
    this.tag[i] = frame;
    this.buttons[i] = buttons;
    this.aim[i] = aim;
  }

  step(): void {
    const { sim, prev, cur, inputs, events, me } = this;
    if (this.held) {
      this.frame++;
      return;
    }
    if (me >= 0) {
      const i = this.frame % RING;
      const mine = inputs[me]!;
      // Frames skipped by a clock jump repeat the last known input, like the server does.
      if (this.tag[i] === this.frame) {
        mine.buttons = this.buttons[i]!;
        mine.aim = this.aim[i]!;
      }
    }
    sim.copyWorld(prev, cur);
    events.length = 0;
    sim.step(cur, inputs, events);
    this.frame++;
    if (cur.round !== prev.round || cur.level !== prev.level || (cur.phase === Phase.Intro && prev.phase !== Phase.Intro)) {
      sim.copyWorld(cur, prev);
      this.held = true;
      return;
    }
    if (events.length) this.onStep(events, this.frame);
  }

  /** Start from the truth at `base` and catch up to `frame`. Everyone else keeps doing what they were. */
  replay(truth: World, base: number, frame: number): void {
    this.sim.copyWorld(this.cur, truth);
    this.sim.copyWorld(this.prev, truth);
    this.base = this.frame = base;
    this.held = false;
    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.inputs[i]!.buttons = truth.players[i]!.buttons;
      this.inputs[i]!.aim = truth.players[i]!.aim;
    }
    while (this.frame < frame) this.step();
  }
}
