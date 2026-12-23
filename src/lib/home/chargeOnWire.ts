// The electric field lines of a charge that slides along a wire. News of the charge's
// motion travels outward at the speed of light, so when it is shaken the lines carry the
// kinks away from it.
//
// Each field line is made of points that left the charge one after another, all in the same
// direction as seen by the charge, and have moved at the speed of light since. For motion
// along a straight line this gives the exact field lines (Liénard–Wiechert).

import { clamp } from './stage.ts';

export const LIGHT = 130; // units/s
export const MAX_SPEED = 0.7 * LIGHT;
export const REACH = 72; // how far from the charge the lines are drawn
const LAG = 0.06; // s, how quickly the charge's velocity follows the reader's hand
export const MEMORY = REACH / LIGHT + 0.1; // s

export interface Sample {
  t: number;
  x: number;
  v: number;
}

/** Move the charge toward `target`. It never reaches the speed of light. */
export function stepCharge(now: Sample, target: number, dt: number): Sample {
  const wanted = clamp((target - now.x) * 9, -MAX_SPEED, MAX_SPEED);
  const v = now.v + (wanted - now.v) * (1 - Math.exp(-dt / LAG));
  return { t: now.t + dt, x: now.x + v * dt, v };
}

/** Add a sample, newest last, and forget those whose news has left the picture. */
export function remember(history: Sample[], sample: Sample): Sample[] {
  const oldest = sample.t - MEMORY;
  const firstNeeded = history.findIndex((_, i) => (history[i + 1]?.t ?? Infinity) > oldest);
  return [...history.slice(Math.max(0, firstNeeded)), sample];
}

/** The charge at time t. Before the record begins it was at rest. */
export function chargeAt(history: Sample[], t: number): Sample {
  const first = history[0]!;
  if (t <= first.t) return { t, x: first.x, v: 0 };
  for (let i = history.length - 1; i > 0; i -= 1) {
    const a = history[i - 1]!;
    if (a.t > t) continue;
    const b = history[i]!;
    const f = Math.min(1, (t - a.t) / (b.t - a.t));
    return { t, x: a.x + (b.x - a.x) * f, v: a.v + (b.v - a.v) * f };
  }
  return first;
}

/**
 * The point of a field line that left the charge `ago` seconds before the newest sample.
 * `angle` is the line's direction as seen by the charge, from the wire.
 */
export function fieldLinePoint(history: Sample[], angle: number, ago: number): { x: number; y: number } {
  const then = chargeAt(history, history[history.length - 1]!.t - ago);
  const beta = then.v / LIGHT;
  // Seen from outside, a moving charge throws its lines forward.
  const cos = (Math.cos(angle) + beta) / (1 + beta * Math.cos(angle));
  const sin = (Math.sin(angle) * Math.sqrt(1 - beta * beta)) / (1 + beta * Math.cos(angle));
  return { x: then.x + LIGHT * ago * cos, y: LIGHT * ago * sin };
}
