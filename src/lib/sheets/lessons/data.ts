/** The data in the lessons: one pendulum, and one cart. Made up with random noise, and the same every time. */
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

// --- A cart on a ramp ----------------------------------------------------------------------

const cart = noiseFrom(1609);
const CART_STEP = 0.05;
const RELEASE = 0.4;
const CAUGHT = 1.65;
/** In m/s². */
const ACCELERATION = 0.8;

export const CART_FILE = 'cart_run.csv';
export const CART_HEADINGS = ['Time (s)', 'Position (m)'];
/** Lines above the headings, as sensor programs write them. */
export const CART_NOTES = ['Cart on a ramp', 'Motion sensor at 20 readings per second'];
/** Index of the reading without an echo. */
export const CART_GAP = 17;
export const CART: (readonly [time: number, position: number | 'no echo'])[] = Array.from({ length: 41 }, (_, i) => {
  const time = round(i * CART_STEP, 2);
  const rolling = Math.max(0, Math.min(time, CAUGHT) - RELEASE);
  const position = round(0.25 + 0.5 * ACCELERATION * rolling ** 2 + 0.001 * cart(), 3);
  return [time, i === CART_GAP ? 'no echo' : position];
});

/** The rows of the file that students import. */
export const cartRows = (): (string | number)[][] => [...CART_NOTES.map((note) => [note]), CART_HEADINGS, ...CART.map((reading) => [...reading])];
