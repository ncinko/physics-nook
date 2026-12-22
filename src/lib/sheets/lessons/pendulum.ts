/** The data in the lessons: one pendulum. Simulated, and the same every time. */
import { createRng } from '../../shared/rng.ts';

export const LENGTHS = [0.2, 0.4, 0.6, 0.8, 1];
/** Swings timed in one go. */
export const SWINGS = 10;
export const G = 9.81;
/** Typical spread of a hand-held stopwatch, in seconds. */
const SPREAD = 0.08;

/** Close to a normal distribution, with a spread of 1. */
const noiseFrom = (seed: number): (() => number) => {
  const rng = createRng(seed);
  return () => Array.from({ length: 12 }, () => rng.next()).reduce((sum, value) => sum + value, -6);
};
const round = (value: number, places: number): number => Number(value.toFixed(places));
const periodOf = (length: number): number => 2 * Math.PI * Math.sqrt(length / G);

const timing = noiseFrom(1851);
/** Seconds for ten swings at each length, read to 0.01 s. */
export const TIMES = LENGTHS.map((length) => round(SWINGS * periodOf(length) + SPREAD * timing(), 2));
export const PERIODS = TIMES.map((time) => round(time / SWINGS, 3));

const angle = noiseFrom(1673);
/** Seconds between two readings of the angle sensor. */
export const ANGLE_STEP = 0.05;
/** The angle of a 1 m pendulum in degrees, one reading after another. */
export const ANGLES = Array.from({ length: 101 }, (_, i) => {
  const t = i * ANGLE_STEP;
  return round(12 * Math.exp(-t / 60) * Math.cos((2 * Math.PI * t) / periodOf(1)) + 0.08 * angle(), 1);
});

const trial = noiseFrom(1602);
/** The period of the 1 m pendulum, measured again and again. One trial went wrong. */
export const TRIALS: (number | 'missed')[] = Array.from({ length: 10 }, (_, i) => {
  const period = round(periodOf(1) + (SPREAD / SWINGS) * trial(), 3);
  return i === 5 ? 'missed' : period;
});
