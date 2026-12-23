// A string fixed at both ends, plucked into a smooth bump. The exact solution of the wave
// equation is two half-height copies of the bump travelling apart. Repeating the string
// beyond its ends, upside down each time, makes them reflect as they should.

export const FROM = 28;
export const TO = 292;
export const WAVE_SPEED = 170; // units/s
const LENGTH = TO - FROM;
const BUMP = 46; // half-width of a pluck
const FADE_SECONDS = 2.4;
const SMALLEST = 0.25; // units; below this the string looks still
const DRAW_SECONDS = 0.25; // how long it takes to pull the string aside when no hand does it

export interface Pluck {
  /** Where the string was pulled, and how far (down is positive, as on the screen). */
  at: number;
  pull: number;
  /** Seconds since it was let go. Before that, the string is still being pulled aside. */
  age: number;
}

/** The bump's height at x, as a fraction of the pull. It always reaches zero at the ends. */
function bump(x: number, at: number): number {
  const half = Math.min(BUMP, x < at ? at - FROM : TO - at);
  const u = Math.abs(x - at) / half;
  return u >= 1 ? 0 : (1 + Math.cos(Math.PI * u)) / 2;
}

/** The bump on an endless string that repeats upside down beyond each end. */
function repeated(x: number, at: number): number {
  const s = (((x - FROM) % (2 * LENGTH)) + 2 * LENGTH) % (2 * LENGTH);
  return s <= LENGTH ? bump(FROM + s, at) : -bump(TO - (s - LENGTH), at);
}

const height = ({ pull, age }: Pluck): number =>
  pull * (age < 0 ? Math.max(0, 1 + age / DRAW_SECONDS) : Math.exp(-age / FADE_SECONDS));

export const isStill = (pluck: Pluck): boolean => pluck.age >= 0 && Math.abs(height(pluck)) < SMALLEST;

/** How far the string is from the line at x. */
export function displacement(pluck: Pluck, x: number): number {
  if (x <= FROM || x >= TO) return 0;
  const travelled = WAVE_SPEED * Math.max(0, pluck.age);
  const shape = (repeated(x - travelled, pluck.at) + repeated(x + travelled, pluck.at)) / 2;
  return height(pluck) * shape;
}
