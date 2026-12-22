/** The running example: ten swings of a pendulum, timed at five lengths. Simulated, and the same every time. */
import { createRng } from '../../shared/rng.ts';

export const LENGTHS = [0.2, 0.4, 0.6, 0.8, 1];
/** Swings timed in one go. */
export const SWINGS = 10;
const G = 9.81;
/** Typical spread of a hand-held stopwatch, in seconds. */
const SPREAD = 0.08;

const rng = createRng(1851);
/** Close to a normal distribution, with a spread of 1. */
const noise = (): number => Array.from({ length: 12 }, () => rng.next()).reduce((sum, value) => sum + value, -6);

/** Seconds for ten swings at each length, read to 0.01 s. */
export const TIMES = LENGTHS.map((length) => Number((SWINGS * 2 * Math.PI * Math.sqrt(length / G) + SPREAD * noise()).toFixed(2)));
