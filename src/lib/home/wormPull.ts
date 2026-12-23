// A chicken and a worm on a ruler. Left alone, the chicken strolls beside the worm. When a
// reader takes hold of it, it runs to the worm, picks up the free end and pulls.

import { stroll, walkTo, standAt, type Range, type Walker } from './wander.ts';

export const ZERO_X = 20;
export const CM = 28;
export const MIN_CM = 2;
export const MAX_CM = 7.8;
export const REST_CM = 5; // the worm's length when nothing pulls it

const STROLL_SPEED = 34; // units/s
const FETCH_SPEED = 520;
const FOLLOW = 22; // 1/s, how quickly the worm's end keeps up with the reader's hand
const STIFFNESS = 260; // 1/s^2, the spring that takes the worm back to its own length
const DAMPING = 13; // 1/s
const LET_GO_SECONDS = 0.7;

export interface WormPull {
  chicken: Walker;
  length: number; // cm
  /** cm/s, while the worm springs back */
  rate: number;
  /** The chicken has the worm's end in its beak. */
  holding: boolean;
  /** Seconds since the reader let go. */
  idle: number;
}

export const wormEnd = (length: number): number => ZERO_X + length * CM;

export const startPull = (strollFrom: number): WormPull => ({
  chicken: standAt(strollFrom, -1, 1.5),
  length: REST_CM,
  rate: 0,
  holding: false,
  idle: LET_GO_SECONDS,
});

export interface PullInput {
  /** The length the reader is asking for, or null when nobody is pulling. */
  want: number | null;
  /** How far in front of the chicken's middle its beak is. */
  beak: number;
  /** Where the chicken may stroll, or null when it should stand still. */
  range: Range | null;
  random?: () => number;
}

export function stepPull(state: WormPull, dt: number, { want, beak, range, random }: PullInput): WormPull {
  if (want !== null) {
    if (!state.holding) {
      const spot = wormEnd(state.length) + beak;
      const chicken = walkTo(state.chicken, spot, FETCH_SPEED, dt);
      return { ...state, chicken: { ...chicken, facing: chicken.x === spot ? -1 : chicken.facing }, rate: 0, holding: chicken.x === spot, idle: 0 };
    }
    const length = Math.abs(want - state.length) < 0.004 ? want : state.length + (want - state.length) * (1 - Math.exp(-FOLLOW * dt));
    const x = wormEnd(length) + beak;
    const walked = state.chicken.walked + Math.abs(x - state.chicken.x);
    return { chicken: { ...state.chicken, x, facing: -1, walked }, length, rate: 0, holding: true, idle: 0 };
  }

  const idle = state.idle + dt;
  if (state.holding && idle < LET_GO_SECONDS) return { ...state, idle };

  // Let go: the worm springs back to its own length, and the chicken wanders off.
  const h = Math.min(dt, 1 / 60);
  const rate = state.rate + (STIFFNESS * (REST_CM - state.length) - DAMPING * state.rate) * h;
  const length = state.length + rate * h;
  const settled = Math.abs(length - REST_CM) < 0.004 && Math.abs(rate) < 0.05;
  const chicken = state.holding ? standAt(state.chicken.x, -1) : state.chicken;
  return {
    chicken: range ? stroll(chicken, dt, range, STROLL_SPEED, random) : chicken,
    length: settled ? REST_CM : length,
    rate: settled ? 0 : rate,
    holding: false,
    idle,
  };
}
