// An animal that strolls about on the home page's line when nobody is playing with it.

import { clamp } from './stage.ts';

export interface Walker {
  x: number;
  /** Which way it faces: 1 is right. */
  facing: 1 | -1;
  /** Where it is walking to. */
  goal: number;
  /** Seconds left standing still before it picks its next goal. */
  pause: number;
  /** Distance walked so far, which sets its stride. */
  walked: number;
}

export interface Range {
  from: number;
  to: number;
}

const MIN_PAUSE = 0.8; // s
const MAX_PAUSE = 3.2;

/** An animal standing at x, about to look around for a while. */
export const standAt = (x: number, facing: 1 | -1 = 1, pause = MIN_PAUSE): Walker => ({
  x,
  facing,
  goal: x,
  pause,
  walked: 0,
});

export const isWalking = (walker: Walker): boolean => walker.pause <= 0 && walker.goal !== walker.x;

/** Go toward x at `speed`, however far that is, and stop exactly there. */
export function walkTo(walker: Walker, x: number, speed: number, dt: number): Walker {
  const gap = x - walker.x;
  if (gap === 0) return walker;
  const step = Math.min(Math.abs(gap), speed * dt);
  const facing = gap > 0 ? 1 : -1;
  return { ...walker, x: Math.abs(gap) <= step ? x : walker.x + facing * step, facing, walked: walker.walked + step };
}

/**
 * Stand for a while, walk somewhere else in the range, and repeat. Goals are at least
 * a third of the range away, so the animal strolls rather than fidgets.
 */
export function stroll(walker: Walker, dt: number, range: Range, speed: number, random = Math.random): Walker {
  if (walker.pause > 0) {
    const pause = walker.pause - dt;
    if (pause > 0) return { ...walker, pause };
    const width = range.to - range.from;
    const x = clamp(walker.x, range.from, range.to);
    const roomLeft = Math.max(0, x - range.from - width / 3);
    const roomRight = Math.max(0, range.to - x - width / 3);
    const pick = random() * (roomLeft + roomRight);
    const goal = pick < roomLeft ? range.from + pick : range.to - (pick - roomLeft);
    return { ...walker, pause: 0, goal };
  }
  const next = walkTo(walker, clamp(walker.goal, range.from, range.to), speed, dt);
  const arrived = next.x === clamp(next.goal, range.from, range.to);
  return arrived ? { ...next, goal: next.x, pause: MIN_PAUSE + random() * (MAX_PAUSE - MIN_PAUSE) } : next;
}
