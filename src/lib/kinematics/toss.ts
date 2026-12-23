import { G, kineticEnergy, potentialEnergy } from '../energy/drop.ts';

// A ball thrown straight up and caught at the same height, for the
// predict-then-run graphs. Up is positive and the hand is at height zero.

export const TOSS_SPEED = 9.8; // m/s, so the ball is in the air for exactly 2 s
export const TOSS_DURATION = (2 * TOSS_SPEED) / G;
export const TOSS_MASS = 0.5; // kg
export const TOSS_ENERGY = kineticEnergy(TOSS_MASS, TOSS_SPEED); // J

export const tossVelocity = (t: number) => TOSS_SPEED - G * t;
export const tossHeight = (t: number) => TOSS_SPEED * t - (G * t * t) / 2;
export const tossKinetic = (t: number) => kineticEnergy(TOSS_MASS, tossVelocity(t));
export const tossPotential = (t: number) => potentialEnergy(TOSS_MASS, tossHeight(t));

/** The times a reader sketches at: the throw, the top, the catch and halfway to each. */
export const TOSS_TIMES = [0, 0.25, 0.5, 0.75, 1].map((fraction) => fraction * TOSS_DURATION);

type Sketch = readonly number[];

const matches = (sketch: Sketch, actual: (t: number) => number, tolerance: number) =>
  TOSS_TIMES.every((t, index) => Math.abs(sketch[index]! - actual(t)) <= tolerance);

/** What a sketch of velocity against time says about how the reader pictures the throw. */
export function describeVelocitySketch(sketch: Sketch): string {
  const [start, , top, falling, end] = sketch as [number, number, number, number, number];
  if (matches(sketch, tossVelocity, 1.5)) {
    return 'Your sketch matches. The velocity drops by 9.8 m/s every second on the way up, at the top and on the way down, so the graph is one straight line.';
  }
  if (start < -1.5 && end > 1.5) {
    return 'Your sketch is upside down. Up is positive here, so the velocity starts above zero and ends below it.';
  }
  if (start < 4) {
    return 'The ball leaves the hand already moving. Its velocity is largest at that moment, and gravity reduces it from then on.';
  }
  if (falling > 1.5 && end > 1.5) {
    return 'You sketched the speed. On the way down the ball moves in the negative direction, so its velocity is below zero.';
  }
  if (Math.abs(top) > 1.5) {
    return 'At the top, 1 s after the throw, the ball stops for an instant between rising and falling. The velocity passes through zero there.';
  }
  if (end > -4) {
    return 'The ball keeps speeding up until it is caught. It comes back as fast as it left, now moving down.';
  }
  return 'The signs are right. The change is steadier than you drew: the velocity drops by the same 4.9 m/s in every half second, which makes a straight line.';
}

/** The same for kinetic energy against time, next to a given potential energy. */
export function describeKineticSketch(sketch: Sketch): string {
  const [start, rising, top, , end] = sketch as [number, number, number, number, number];
  if (matches(sketch, tossKinetic, 3)) {
    return 'Your sketch matches. Kinetic and potential energy add up to 24 J at every moment, so one curve is the other turned upside down.';
  }
  if (top > start + 3 && top > end + 3) {
    return 'You sketched the shape of the potential energy. The ball stops for an instant at the top, so its kinetic energy is zero there.';
  }
  if (start < 12) {
    return 'The ball leaves the hand moving at its fastest. All 24 J is kinetic at the start, when the potential energy is zero.';
  }
  if (top > 3) {
    return 'At the top the ball stops for an instant. All 24 J is potential, which leaves no kinetic energy.';
  }
  if (end < 21) {
    return 'By the time the ball is caught, the potential energy is back to zero, so all 24 J is kinetic again.';
  }
  return `The start, top and end are right. Use the total in between: at 0.5 s the potential energy is 18 J, which leaves 6 J of the 24 J. You drew ${Math.round(rising)} J.`;
}
