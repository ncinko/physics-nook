// A quantum particle free to move between two walls. Measuring it finds it in one place,
// and from there its wave spreads out again.

import { freeGaussianAt } from '../quantum/timeEvolution.ts';

export const FROM = 16;
export const TO = 304;
const LENGTH = TO - FROM;
const SIGMA = 7; // units, how sharply a measurement finds the particle
const SPEED = 130; // how fast the picture runs through the wave's own time
export const SPREAD_SECONDS = 6; // after this the picture stops
const IMAGES = [-1, 0, 1];

export interface Measured {
  /** Where the particle was found. */
  at: number;
  /** Seconds since then. */
  age: number;
}

/**
 * The chance per unit length of finding the particle at x. A wall reflects the wave upside
 * down, which is the same as adding mirror-image packets beyond it.
 */
export function chanceAt({ at, age }: Measured, x: number): number {
  if (x <= FROM || x >= TO) return 0;
  const time = SPEED * age;
  let re = 0;
  let im = 0;
  for (const n of IMAGES) {
    const straight = freeGaussianAt(x, time, { x0: at + 2 * n * LENGTH, sigma: SIGMA, k0: 0 });
    const mirrored = freeGaussianAt(x, time, { x0: 2 * FROM - at + 2 * n * LENGTH, sigma: SIGMA, k0: 0 });
    re += straight.re - mirrored.re;
    im += straight.im - mirrored.im;
  }
  return re * re + im * im;
}

/** The particle just found at x, or as near to x as the walls allow. */
export const foundAt = (x: number): Measured => ({
  at: Math.min(TO - 2 * SIGMA, Math.max(FROM + 2 * SIGMA, x)),
  age: 0,
});

/** Measure the particle: one place, picked with the chances the wave gives. */
export function measure(state: Measured, random = Math.random): Measured {
  let total = 0;
  const upTo: number[] = [];
  for (let x = FROM + 0.5; x < TO; x += 1) {
    total += chanceAt(state, x);
    upTo.push(total);
  }
  const pick = random() * total;
  const found = Math.max(0, upTo.findIndex((sum) => sum >= pick));
  return foundAt(FROM + 0.5 + found);
}
