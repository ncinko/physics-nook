// A light clock: light bounces between two mirrors, and each round trip is a tick. When the
// clock moves, the light has to cover a slanted path at the same speed, so a tick takes
// longer. The clock moves right for one tick and then left for the next.

export const HEIGHT = 76; // between the mirrors
export const LIGHT = 150; // units/s

/** The light's path up and back down: `half` is how far the clock moves on each leg. */
export const pathLength = (half: number): number => 2 * Math.hypot(half, HEIGHT);

/** The clock's speed as a fraction of the speed of light. */
export const clockSpeed = (half: number): number => half / Math.hypot(half, HEIGHT);

/** How many times longer a tick takes than when the clock stands still. */
export const slowdown = (half: number): number => pathLength(half) / pathLength(0);

/**
 * Where the light is after covering `ticks` ticks, measured from the middle of the lower
 * mirror's track: x to the right and y up.
 */
export function lightAt(ticks: number, half: number): { x: number; y: number } {
  const back = ((ticks % 2) + 2) % 2;
  const s = back <= 1 ? back : 2 - back; // 0 at the left end of the path, 1 at the right
  return { x: half * (2 * s - 1), y: HEIGHT * (1 - Math.abs(2 * s - 1)) };
}
