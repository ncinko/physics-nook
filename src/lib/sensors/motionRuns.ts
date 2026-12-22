/** Finds what happened in a motion detector run: a walk, or a cart rolling down a ramp. DOM-free. */
import { computeFit } from './analysis.ts';
import { velocity } from './derived.ts';
import type { TimeRange } from './types.ts';

export type Direction = 'still' | 'away' | 'back';

export interface MotionPart {
  direction: Direction;
  start: number;
  end: number;
  /** Change in distance from the detector, in metres. */
  change: number;
}

/** Closer than this, a Motion Detector cannot measure. */
export const NEAREST_M = 0.15;
/** Readings this far from their neighbours are bad echoes. */
const JUMP_M = 0.1;
const JUMP_REACH = 3;
/** A shorter part is noise in the one around it. */
const SHORTEST_S = 0.4;

const median = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** The positions without bad echoes, which become missing readings. */
export const withoutJumps = (x: readonly number[]): number[] =>
  x.map((value, i) => {
    if (!Number.isFinite(value)) return Number.NaN;
    const near = x.slice(Math.max(0, i - JUMP_REACH), i + JUMP_REACH + 1).filter(Number.isFinite);
    return Math.abs(value - median(near)) > JUMP_M ? Number.NaN : value;
  });

const missingShare = (x: readonly number[]): number =>
  x.length === 0 ? 1 : x.filter((value) => !Number.isFinite(value)).length / x.length;

/** Splits a run into still and moving parts. Slower than `slowest` counts as still. */
export const motionParts = (t: readonly number[], x: readonly number[], slowest: number): MotionPart[] => {
  const clean = withoutJumps(x);
  const v = velocity(t, clean);
  let parts: { direction: Direction; first: number; last: number }[] = [];
  const join = () => {
    parts = parts.reduce<typeof parts>((kept, part) => {
      const before = kept.at(-1);
      if (before?.direction === part.direction) before.last = part.last;
      else kept.push({ ...part });
      return kept;
    }, []);
  };
  v.forEach((speed, i) => {
    if (!Number.isFinite(speed)) return;
    parts.push({ direction: Math.abs(speed) < slowest ? 'still' : speed > 0 ? 'away' : 'back', first: i, last: i });
  });
  join();
  const length = (part: { first: number; last: number }) => t[part.last] - t[part.first];
  while (parts.length > 1) {
    const shortest = parts.reduce((least, part, i) => (length(part) < length(parts[least]) ? i : least), 0);
    if (length(parts[shortest]) >= SHORTEST_S) break;
    parts[shortest].direction = (parts[shortest - 1] ?? parts[shortest + 1]).direction;
    join();
  }
  return parts.map(({ direction, first, last }) => ({
    direction,
    start: t[first],
    end: t[last],
    change: clean[last] - clean[first],
  }));
};

export type WalkProblem = 'gaps' | 'still' | 'no-pause' | 'no-away' | 'no-back';

const WALK_SLOWEST = 0.12;
const WALK_LEAST_M = 0.4;
const PAUSE_S = 0.8;
const MOST_MISSING = 0.25;

/** What a walk away and back lacks, or null when it has a pause, a part moving away and then one moving back. */
export const walkProblem = (t: readonly number[], x: readonly number[]): WalkProblem | null => {
  if (missingShare(withoutJumps(x)) > MOST_MISSING) return 'gaps';
  const parts = motionParts(t, x, WALK_SLOWEST);
  const away = parts.findIndex(({ direction, change }) => direction === 'away' && change > WALK_LEAST_M);
  const back = parts.findLastIndex(({ direction, change }) => direction === 'back' && change < -WALK_LEAST_M);
  if (away < 0 && back < 0) return 'still';
  if (away < 0) return 'no-away';
  if (back < away) return 'no-back';
  return parts.some(({ direction, start, end }) => direction === 'still' && end - start >= PAUSE_S) ? null : 'no-pause';
};

export type RollProblem = 'gaps' | 'close' | 'still' | 'wrong-way' | 'early' | 'pushed' | 'short' | 'uneven' | 'echo';

export type Roll =
  /** `straight` is where the velocity rises steadily, clear of the release and the stop. */
  { ok: true; straight: TimeRange; acceleration: number } | { ok: false; problem: RollProblem };

const ROLL_SLOWEST = 0.05;
export const ROLL_LEAST_M = 0.4;
/** Speed at the release, in m/s, that only a push gives. */
const PUSH_SPEED = 0.2;
const LEAST_R_SQUARED = 0.95;
/** Share of the distance covered while speeding up. A person soon walks at a steady speed. */
const LEAST_SHARE = 0.4;

export const findRoll = (t: readonly number[], x: readonly number[]): Roll => {
  const no = (problem: RollProblem): Roll => ({ ok: false, problem });
  const clean = withoutJumps(x);
  const parts = motionParts(t, x, ROLL_SLOWEST);
  const moves = parts.filter(({ direction }) => direction !== 'still').sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const [roll] = moves;
  const before = clean.filter((value, i) => Number.isFinite(value) && t[i] <= (roll?.start ?? Infinity));
  if (before.length && median(before) < NEAREST_M) return no('close');
  if (missingShare(clean) > MOST_MISSING) return no('gaps');
  if (!roll || Math.abs(roll.change) < 0.05) return no('still');
  if (roll.direction === 'back') return no('wrong-way');

  const v = velocity(t, clean);
  const inside = t.flatMap((time, i) => (time >= roll.start && time <= roll.end && Number.isFinite(v[i]) ? [i] : []));
  const top = Math.max(...inside.map((i) => v[i]));
  // The smoothing rounds both corners, so the straight part starts after the release and ends before the stop.
  const straight = {
    min: t[inside.find((i) => v[i] >= 0.15 * top)!],
    max: t[inside.find((i) => v[i] >= 0.95 * top)!],
  };
  const fit = computeFit('linear', t, v, straight);
  if (roll.start - t[0] < 0.1 && v[inside[0]] > PUSH_SPEED / 2) return no('early');
  if (fit && fit.predict(roll.start) > PUSH_SPEED) return no('pushed');
  if (roll.change < ROLL_LEAST_M) return no('short');
  if (!fit || fit.pointCount < 5 || fit.rSquared < LEAST_R_SQUARED || fit.coefficients[1] <= 0) return no('uneven');
  const valid = clean.filter((value, i) => Number.isFinite(value) && t[i] >= straight.min && t[i] <= straight.max);
  if (valid.at(-1)! - valid[0] < LEAST_SHARE * roll.change) return no('uneven');
  const within = x.filter((_, i) => t[i] >= straight.min && t[i] <= straight.max);
  const cleanWithin = clean.filter((_, i) => t[i] >= straight.min && t[i] <= straight.max);
  if (missingShare(cleanWithin) > MOST_MISSING) return no('gaps');
  if (within.some((value, i) => Number.isFinite(value) && !Number.isFinite(cleanWithin[i]))) return no('echo');
  return { ok: true, straight, acceleration: fit.coefficients[1] };
};

export type WindowProblem = 'before' | 'after' | 'narrow';

/** How far a window may go past each end of the straight part, in seconds. */
const SLACK_BEFORE_S = 0.2;
const SLACK_AFTER_S = 0.1;

/** What is wrong with a window chosen on the straight part, or null. */
export const windowProblem = (window: TimeRange, straight: TimeRange): WindowProblem | null => {
  if (window.min < straight.min - SLACK_BEFORE_S) return 'before';
  if (window.max > straight.max + SLACK_AFTER_S) return 'after';
  return window.max - window.min < 0.6 * (straight.max - straight.min) ? 'narrow' : null;
};
