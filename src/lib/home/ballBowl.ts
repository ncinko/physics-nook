// A ball in a bowl that the home page's ink line dips into (screen units, y down).

import { LINE_Y, STAGE_W, clamp } from './stage.ts';

const CENTRE = STAGE_W / 2;
const HALF = 132; // half-width of the bowl; the line is flat beyond it
const DEPTH = 60;
const WALL = 112; // the ball's centre stays this close to the middle, so it is always on a slope

const GRAVITY = 420; // units/s^2
const RESTITUTION = 0.6;
const BOUNCE_MIN_SPEED = 30; // slower impacts don't bounce
const ROLL_DRAG = 0.35; // 1/s, applied while in contact
const SLOW_SPEED = 35; // below this the ball loses energy faster, so a swing dies out
const SLOW_DRAG = 1.2; // 1/s
const REST_SLOPE = 0.04;
const SUBSTEP = 1 / 240;

export interface BallState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Roll angle in radians. */
  angle: number;
}

/** Height (screen y) of the line at x: flat, then down into the bowl and back up. */
export function surfaceY(x: number): number {
  const u = Math.min(1, Math.abs(x - CENTRE) / HALF);
  return LINE_Y + (DEPTH / 2) * (1 + Math.cos(Math.PI * u));
}

/** dy/dx of the line at x. */
export function surfaceSlope(x: number): number {
  const u = (x - CENTRE) / HALF;
  return Math.abs(u) >= 1 ? 0 : (-(DEPTH / 2) * Math.PI * Math.sin(Math.PI * u)) / HALF;
}

/** Where the line leaves the level and where it comes back to it. */
export const BOWL_FROM = CENTRE - HALF;
export const BOWL_TO = CENTRE + HALF;

export function bowlPath(samples = 80): string {
  let d = `M${BOWL_FROM} ${LINE_Y}`;
  for (let i = 1; i <= samples; i += 1) {
    const x = BOWL_FROM + (2 * HALF * i) / samples;
    d += `L${x.toFixed(1)} ${surfaceY(x).toFixed(1)}`;
  }
  return d;
}

/** Where a ball of this radius sits when it touches the line at x. */
export function ballOn(x: number, radius: number): BallState {
  const m = surfaceSlope(x);
  const len = Math.sqrt(1 + m * m);
  return { x: x + (m / len) * radius, y: surfaceY(x) - radius / len, vx: 0, vy: 0, angle: 0 };
}

/**
 * How an animal stands on the line at x with its feet `reach` to either side: the
 * height of the line under its middle, and its tilt in radians.
 */
export function standOn(x: number, reach: number): { y: number; tilt: number } {
  const left = surfaceY(x - reach);
  const right = surfaceY(x + reach);
  return { y: Math.min(surfaceY(x), (left + right) / 2), tilt: Math.atan2(right - left, 2 * reach) };
}

/** Height of the ball's lowest point above the line along the normal (negative = penetrating). */
function gap(x: number, y: number, radius: number): number {
  const m = surfaceSlope(x);
  return (surfaceY(x) - y) / Math.sqrt(1 + m * m) - radius;
}

/** At rest means on the line, nearly stationary, and on a nearly flat part of it. A ball
 * passing through zero speed at the top of a swing is still on a slope, so it isn't resting. */
export function isAtRest(ball: BallState, radius: number): boolean {
  return (
    Math.hypot(ball.vx, ball.vy) < 3 &&
    Math.abs(gap(ball.x, ball.y, radius)) < 0.75 &&
    Math.abs(surfaceSlope(ball.x)) < REST_SLOPE
  );
}

const withinWalls = (x: number) => clamp(x, CENTRE - WALL, CENTRE + WALL);

/** Put the ball back on or above the line and inside the picture (used during a drag). */
export function settleAboveBowl(ball: BallState, radius: number): BallState {
  const x = withinWalls(ball.x);
  const m = surfaceSlope(x);
  const lowest = surfaceY(x) - radius * Math.sqrt(1 + m * m);
  return { ...ball, x, y: Math.min(lowest, Math.max(radius, ball.y)) };
}

function substep(b: BallState, dt: number, radius: number): BallState {
  let { x, y, vx, vy, angle } = b;
  vy += GRAVITY * dt;
  x += vx * dt;
  y += vy * dt;

  if (x !== withinWalls(x)) {
    vx = (x < CENTRE ? 1 : -1) * Math.abs(vx) * RESTITUTION;
    x = withinWalls(x);
  }
  if (y < radius) {
    y = radius;
    vy = Math.abs(vy) * RESTITUTION;
  }

  const g = gap(x, y, radius);
  if (g < 0) {
    const m = surfaceSlope(x);
    const len = Math.sqrt(1 + m * m);
    const nx = m / len;
    const ny = -1 / len;
    x += nx * -g;
    y += ny * -g;
    const vn = vx * nx + vy * ny;
    if (vn < 0) {
      const e = -vn > BOUNCE_MIN_SPEED ? RESTITUTION : 0;
      vx -= (1 + e) * vn * nx;
      vy -= (1 + e) * vn * ny;
    }
    const drag = Math.max(0, 1 - (Math.hypot(vx, vy) < SLOW_SPEED ? SLOW_DRAG : ROLL_DRAG) * dt);
    vx *= drag;
    vy *= drag;
    // Rolling without slipping: spin follows the speed along the line.
    const tx = 1 / len;
    const ty = m / len;
    angle += ((vx * tx + vy * ty) / radius) * dt;
  } else {
    angle += (vx / radius) * dt * 0.1; // slow spin in flight
  }
  return { x, y, vx, vy, angle };
}

export function stepBall(ball: BallState, dt: number, radius: number): BallState {
  let state = ball;
  let remaining = Math.min(dt, 0.05);
  while (remaining > 1e-9) {
    const h = Math.min(SUBSTEP, remaining);
    state = substep(state, h, radius);
    remaining -= h;
  }
  return state;
}
