import './toss.test.ts';
import assert from 'node:assert/strict';
import {
  STOP_ZONE_DEFAULTS,
  advanceDwell,
  chooseNextZoneCenter,
  isInsideStopZone,
  sanitizeLeaderboardName,
  selectBestScoresByUniqueName,
  shrinkZoneHalfWidth,
  validateScoreSubmission,
  wrapDelta,
  wrapPosition,
} from '../../src/lib/kinematics/stopZones.ts';
import {
  SAMPLE_T_MAX,
  SAMPLE_T_MIN,
  accelerationOfT,
  areaUnderAcceleration,
  areaUnderVelocity,
  SAMPLE_PATH_LENGTH,
  TURN_END,
  TURN_START,
  V_CRUISE,
  V_REVERSE,
  speedTrend,
  averageRate,
  clampSampleT,
  pathLengthOfT,
  positionOfT,
  velocityOfT,
} from '../../src/lib/kinematics/sampleMotion.ts';
import {
  CROSSING_TIMES,
  LOOP_A,
  SAMPLE2D_PATH_LENGTH,
  SAMPLE2D_T_MAX,
  SAMPLE2D_T_MIN,
  TIP_TIMES,
  accelerationOfT2D,
  magnitude,
  motionTrend2D,
  pathLength2DOfT,
  positionOfT2D,
  splitAcceleration,
  velocityOfT2D,
  type Vec2,
} from '../../src/lib/kinematics/sampleMotion2D.ts';
import {
  LAUNCH_ANGLE_MAX,
  LAUNCH_ANGLE_MIN,
  LAUNCH_SPEED_MAX,
  launchComponents,
  launchFromPointer,
} from '../../src/lib/kinematics/launch.ts';
import {
  catPathAnswer,
  gradeDots,
  gradeSummary,
  snapToGrid,
  toggleDot,
} from '../../src/lib/kinematics/gridDotProblem.ts';
import {
  BASE_RANGE_M,
  HIT_RADIUS_M,
  TARGET_MAX_M,
  TARGET_MIN_JUMP_M,
  TARGET_MIN_M,
  ZOOM_STEP_M,
  gridStep,
  isHit,
  nextTargetX,
  zoomedRange,
} from '../../src/lib/kinematics/projectileLauncher.ts';
import { stripsUnder } from '../../src/lib/kinematics/areaStrips.ts';
import { metadataAction } from '../../src/lib/kinematics/videoAnalysis.ts';
import {
  buildCaptionLines,
  fitSummaryGroups,
  fitSummaryLines,
  fitSummaryNote,
  fitSummaryProblem,
  type FitSummaryInput,
  type PlotExportMeta,
} from '../../src/lib/kinematics/fitSummary.ts';
import {
  TUTORIAL_FRAME_COUNT,
  TUTORIAL_SCALE_FRAME,
  TUTORIAL_STEPS,
  TUTORIAL_STEP_FRAMES,
  TUTORIAL_TARGET_POINTS,
  clampTutorialIndex,
  isLastTutorialStep,
  type TutorialAnchor,
  type TutorialProgress,
} from '../../src/lib/kinematics/videoTutorial.ts';
import { readFileSync } from 'node:fs';
import type { TargetGraph } from '../../src/lib/kinematics/motionGame.ts';
import type { MotionSample } from '../../src/lib/vernier/motionStream.ts';
import { fixed } from '../../src/utils/format.ts';
import { TAU, pointerToTime, timeToAngle, wrapTime } from '../../src/lib/kinematics/stopwatch.ts';
import {
  HEDGEHOG_CELLS,
  HEDGEHOG_CELL_H,
  HEDGEHOG_CELL_W,
  HEDGEHOG_SHEET_COLS,
  HEDGEHOG_SHEET_H,
  HEDGEHOG_SHEET_ROWS,
  HEDGEHOG_SHEET_SRC,
  HEDGEHOG_SHEET_W,
  HEDGEHOG_GUTTER,
  HEDGEHOG_ROLL_RADIUS,
  rollPose,
  HEDGEHOG_STAND_FRAME,
  cellOrigin,
  type HedgehogFrameName,
} from '../../src/components/kinematics/hedgehogSheet.ts';
import {
  BRACE_SPEED,
  BRAKE_FRAME,
  IDLE_SPEED,
  RUN_CYCLE,
  RUN_SPEED,
  ROLL_FRAME,
  ROLL_SPEED,
  RUN_STRIDE,
  STAND_FRAME,
  rollAngle,
  WALK_CYCLE,
  WALK_STRIDE,
  hedgehogGait,
  hedgehogTopdownGait,
  hedgehogTopdownHeading,
  strideIndex,
  TOPDOWN_RUN_CYCLE,
  TOPDOWN_RUN_SPEED,
  TOPDOWN_STAND_FRAME,
  TOPDOWN_WALK_CYCLE,
} from '../../src/lib/kinematics/hedgehogGait.ts';
import {
  HEDGEHOG_TOPDOWN_CELL,
  HEDGEHOG_TOPDOWN_CELLS,
  HEDGEHOG_TOPDOWN_GUTTER,
  HEDGEHOG_TOPDOWN_SHEET_COLS,
  HEDGEHOG_TOPDOWN_SHEET_H,
  HEDGEHOG_TOPDOWN_SHEET_ROWS,
  HEDGEHOG_TOPDOWN_SHEET_SRC,
  HEDGEHOG_TOPDOWN_SHEET_W,
  topdownCellOrigin,
} from '../../src/components/kinematics/hedgehogTopdownSheet.ts';
import {
  selectBestGoalRushScoresByUniqueName,
  validateGoalRushScoreSubmission,
} from '../../src/lib/kinematics/goalRush.ts';
import {
  deriveSeries,
  estimateFrameRate,
  frameFromCalibration,
  frameIndexForTime,
  kinematicsFromQuadratic,
  niceTicks,
  sampleValue,
  serializeTracks,
  timeForFrameIndex,
  toPhysical,
  toPixel,
  upsertPoint,
  type Calibration,
  type CoordinateFrame,
  type TrackedPoint,
} from '../../src/lib/kinematics/videoAnalysis.ts';
import { fitPolynomial } from '../../src/lib/math/leastSquares.ts';
import { formatMeasurement } from '../../src/lib/measurement/uncertainty.ts';

const near = (actual: number, expected: number, epsilon = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} should be near ${expected}`);
};

near(wrapDelta(5.8, -5.8, 6), -0.4);
near(wrapDelta(-5.8, 5.8, 6), 0.4);
near(wrapPosition(6.2, 6), -5.8);
near(wrapPosition(-6.2, 6), 5.8);

assert.equal(isInsideStopZone(5.9, -5.9, 0.3, 6), true);
assert.equal(isInsideStopZone(2.0, 3.0, 0.4, 6), false);

assert.deepEqual(
  advanceDwell({
    currentDwell: 0.4,
    dt: 0.11,
    inside: true,
    velocity: 0.1,
  }),
  {
    dwell: 0.51,
    slow: true,
    stopComplete: true,
  },
);

assert.deepEqual(
  advanceDwell({
    currentDwell: 0.4,
    dt: 0.2,
    inside: true,
    velocity: STOP_ZONE_DEFAULTS.velocityThresholdMps + 0.01,
  }),
  {
    dwell: 0,
    slow: false,
    stopComplete: false,
  },
);

near(shrinkZoneHalfWidth(1, 0.25, 0.5), 0.5);
near(shrinkZoneHalfWidth(0.3, 0.25, 0.5), 0.25);

const chosen = chooseNextZoneCenter({
  currentPosition: 0,
  worldHalfWidth: 6,
  random: () => 0.95,
});
assert.ok(chosen > 4.5);

assert.equal(sanitizeLeaderboardName('  Ada   Lovelace  '), 'Ada Lovelace');
assert.equal(sanitizeLeaderboardName(''), 'Player');
assert.equal(sanitizeLeaderboardName('abcdefghijklmnopqrstuvwxyzzz'), 'abcdefghijklmnopqrstuvwx');

assert.equal(
  validateScoreSubmission({
    name: 'Nook',
    timeMs: STOP_ZONE_DEFAULTS.minScoreTimeMs,
    stops: STOP_ZONE_DEFAULTS.winStops,
  }).ok,
  true,
);

assert.equal(
  validateScoreSubmission({
    name: 'Nook',
    timeMs: STOP_ZONE_DEFAULTS.minScoreTimeMs - 1,
    stops: STOP_ZONE_DEFAULTS.winStops,
  }).ok,
  false,
);

assert.equal(
  validateScoreSubmission({
    name: 'Nook',
    timeMs: 12000,
    stops: STOP_ZONE_DEFAULTS.winStops - 1,
  }).ok,
  false,
);

assert.deepEqual(
  selectBestScoresByUniqueName(
    [
      { name: 'nick', timeMs: 30000, createdAt: 3 },
      { name: 'Ada', timeMs: 25000, createdAt: 2 },
      { name: 'Nick', timeMs: 28000, createdAt: 4 },
      { name: 'ada ', timeMs: 26000, createdAt: 1 },
    ],
    10,
  ),
  [
    { name: 'Ada', timeMs: 25000, createdAt: 2 },
    { name: 'Nick', timeMs: 28000, createdAt: 4 },
  ],
);

assert.equal(
  validateGoalRushScoreSubmission({
    name: 'Nook',
    score: 5,
    normalHits: 2,
    goldenHits: 1,
    durationMs: 30000,
  }).ok,
  true,
);

assert.equal(
  validateGoalRushScoreSubmission({
    name: 'Nook',
    score: 4,
    normalHits: 2,
    goldenHits: 1,
    durationMs: 30000,
  }).ok,
  false,
);

assert.deepEqual(
  selectBestGoalRushScoresByUniqueName(
    [
      { name: 'nick', score: 8, normalHits: 5, goldenHits: 1, durationMs: 32000, createdAt: 3 },
      { name: 'Ada', score: 11, normalHits: 5, goldenHits: 2, durationMs: 34000, createdAt: 2 },
      { name: 'Nick', score: 8, normalHits: 5, goldenHits: 1, durationMs: 30000, createdAt: 4 },
      { name: 'ada ', score: 9, normalHits: 6, goldenHits: 1, durationMs: 26000, createdAt: 1 },
    ],
    10,
  ),
  [
    { name: 'Ada', score: 11, normalHits: 5, goldenHits: 2, durationMs: 34000, createdAt: 2 },
    { name: 'Nick', score: 8, normalHits: 5, goldenHits: 1, durationMs: 30000, createdAt: 4 },
  ],
);


// Sample motion shared by the kinematics graph explorers: the derivative and
// area relationships the lesson page claims must actually hold.
const numericDerivative = (f: (t: number) => number, t: number, h = 1e-6) =>
  (f(t + h) - f(t - h)) / (2 * h);

const numericIntegral = (f: (t: number) => number, t1: number, t2: number, steps = 20000) => {
  const dt = (t2 - t1) / steps;
  let total = 0;
  for (let i = 0; i < steps; i += 1) {
    total += f(t1 + (i + 0.5) * dt) * dt;
  }
  return total;
};

[0.5, 2, 4.4, 7, 9.5].forEach((t) => {
  near(numericDerivative(positionOfT, t), velocityOfT(t), 1e-5);
  near(numericDerivative(velocityOfT, t), accelerationOfT(t), 1e-5);
});

near(numericIntegral(accelerationOfT, 2, 9), areaUnderAcceleration(2, 9), 1e-6);
near(numericIntegral(velocityOfT, 2, 9), areaUnderVelocity(2, 9), 1e-6);

// The signed area is negative while a(t) is below the axis.
assert.ok(areaUnderAcceleration(0, 2) < 0);
assert.ok(areaUnderAcceleration(6, 10) > 0);

near(averageRate(velocityOfT, 2, 9), (velocityOfT(9) - velocityOfT(2)) / 7);

assert.equal(clampSampleT(-3), SAMPLE_T_MIN);
assert.equal(clampSampleT(42), SAMPLE_T_MAX);
assert.equal(clampSampleT(4.4), 4.4);

// The cycle has to close: the hedgehog leaves at the same velocity it arrived
// with, and with the same (zero) acceleration, so wrapping the animation shows
// no jump in speed, gait, or whether it is speeding up.
assert.equal(velocityOfT(SAMPLE_T_MIN), velocityOfT(SAMPLE_T_MAX));
assert.equal(velocityOfT(SAMPLE_T_MIN), V_CRUISE);
assert.equal(accelerationOfT(SAMPLE_T_MIN), 0);
assert.equal(accelerationOfT(SAMPLE_T_MAX), 0);
assert.equal(speedTrend(velocityOfT(0), accelerationOfT(0)), 'constant');
assert.equal(speedTrend(velocityOfT(10), accelerationOfT(10)), 'constant');

// It enters at one end of the track and leaves at the other.
near(positionOfT(SAMPLE_T_MIN), 0, 1e-12);
near(positionOfT(SAMPLE_T_MAX), 10, 1e-9);

// Acceleration is exactly zero across both constant-velocity stretches, so
// x(t) is straight and v(t) is flat there.
[0, 0.5, 1, TURN_START, TURN_END, 9, 9.5, SAMPLE_T_MAX].forEach((t) => {
  assert.equal(accelerationOfT(t), 0, `acceleration should be exactly zero at t=${t}`);
  assert.equal(velocityOfT(t), V_CRUISE, `velocity should hold at t=${t}`);
});
near(averageRate(positionOfT, 0, TURN_START), V_CRUISE, 1e-12);
near(averageRate(positionOfT, TURN_END, SAMPLE_T_MAX), V_CRUISE, 1e-9);
// Straight line: the midpoint sits exactly halfway between the endpoints.
near(positionOfT(TURN_START / 2), positionOfT(TURN_START) / 2, 1e-12);

// A full sine period of acceleration integrates to nothing, which is precisely
// why the velocity comes back to where it began.
near(areaUnderAcceleration(TURN_START, TURN_END), 0, 1e-9);

// Acceleration is continuous into and out of the turning section.
near(accelerationOfT(TURN_START + 1e-6), 0, 1e-5);
near(accelerationOfT(TURN_END - 1e-6), 0, 1e-5);

// Exactly two turnarounds: right, then left, then right again.
const signChanges: number[] = [];
let previousVelocity = velocityOfT(SAMPLE_T_MIN);
for (let t = 0.001; t <= SAMPLE_T_MAX; t += 0.001) {
  const v = velocityOfT(t);
  if (previousVelocity > 0 !== v > 0) {
    signChanges.push(t);
  }
  previousVelocity = v;
}
assert.equal(signChanges.length, 2, 'the motion should turn around exactly twice');
assert.ok(signChanges[0] > TURN_START && signChanges[1] < TURN_END);

// The leftward excursion bottoms out halfway through the turning section.
near(velocityOfT((TURN_START + TURN_END) / 2), V_REVERSE, 1e-9);
assert.ok(V_REVERSE < 0);
assert.ok(V_CRUISE > 0);

// Speed trend is about speed, not velocity.
assert.equal(speedTrend(2, 0), 'constant');
assert.equal(speedTrend(-0.8, 0), 'constant');
assert.equal(speedTrend(2, 1), 'speeding-up');
assert.equal(speedTrend(-2, -1), 'speeding-up', 'leftward and getting faster is speeding up');
assert.equal(speedTrend(2, -1), 'slowing-down');
assert.equal(speedTrend(-2, 1), 'slowing-down');
assert.equal(speedTrend(0, -1), 'speeding-up', 'from rest, any acceleration speeds it up');

// 2D sample motion: the figure eight behind the 2D kinematics hedgehog.
{
  const component = (f: (t: number) => Vec2, key: 'x' | 'y') => (t: number) => f(t)[key];
  [0.3, 1.7, 2.5, 4.1, 6.6, 8.9].forEach((t) => {
    (['x', 'y'] as const).forEach((key) => {
      near(numericDerivative(component(positionOfT2D, key), t), velocityOfT2D(t)[key], 1e-5);
      near(numericDerivative(component(velocityOfT2D, key), t), accelerationOfT2D(t)[key], 1e-5);
    });
  });

  // The loop closes, so the animation wraps without a jump.
  [positionOfT2D, velocityOfT2D, accelerationOfT2D].forEach((f) => {
    near(f(SAMPLE2D_T_MIN).x, f(SAMPLE2D_T_MAX).x, 1e-9);
    near(f(SAMPLE2D_T_MIN).y, f(SAMPLE2D_T_MAX).y, 1e-9);
  });

  // Acceleration vanishes at the crossing...
  CROSSING_TIMES.forEach((t) => {
    near(magnitude(accelerationOfT2D(t)), 0, 1e-9);
    near(positionOfT2D(t).x, 0, 1e-9);
    assert.equal(motionTrend2D(velocityOfT2D(t), accelerationOfT2D(t)).speed, 'constant');
    assert.equal(motionTrend2D(velocityOfT2D(t), accelerationOfT2D(t)).turn, 'straight');
  });

  // ...and is purely sideways at the lobe tips: turning, speed momentarily fixed.
  TIP_TIMES.forEach((t) => {
    const v = velocityOfT2D(t);
    const a = accelerationOfT2D(t);
    near(v.x * a.x + v.y * a.y, 0, 1e-9);
    assert.ok(magnitude(a) > 1, 'the hedgehog is turning hard at the tips');
    near(Math.abs(positionOfT2D(t).x), LOOP_A, 1e-9);
    assert.equal(motionTrend2D(v, a).speed, 'constant');
  });
  // The two lobes go round in opposite senses.
  assert.equal(motionTrend2D(velocityOfT2D(TIP_TIMES[0]), accelerationOfT2D(TIP_TIMES[0])).turn, 'right');
  assert.equal(motionTrend2D(velocityOfT2D(TIP_TIMES[1]), accelerationOfT2D(TIP_TIMES[1])).turn, 'left');

  // Between them it speeds up and slows down while turning.
  const trends = new Set<string>();
  let minSpeed = Infinity;
  let maxSpeed = 0;
  for (let t = 0; t < SAMPLE2D_T_MAX; t += 0.01) {
    const v = velocityOfT2D(t);
    const trend = motionTrend2D(v, accelerationOfT2D(t));
    trends.add(`${trend.speed}/${trend.turn}`);
    minSpeed = Math.min(minSpeed, magnitude(v));
    maxSpeed = Math.max(maxSpeed, magnitude(v));
  }
  ['speeding-up/left', 'speeding-up/right', 'slowing-down/left', 'slowing-down/right'].forEach((combo) =>
    assert.ok(trends.has(combo), `the loop should include ${combo}`),
  );
  // Both gaits show up, and it never stops.
  assert.ok(minSpeed > BRACE_SPEED && minSpeed < RUN_SPEED, `min speed ${minSpeed}`);
  assert.ok(maxSpeed > RUN_SPEED && maxSpeed < ROLL_SPEED, `max speed ${maxSpeed}`);

  // Path length accumulates |v| and never decreases.
  near(pathLength2DOfT(SAMPLE2D_T_MIN), 0);
  near(SAMPLE2D_PATH_LENGTH, numericIntegral((t) => magnitude(velocityOfT2D(t)), 0, SAMPLE2D_T_MAX), 1e-4);
  near(pathLength2DOfT(3.3), numericIntegral((t) => magnitude(velocityOfT2D(t)), 0, 3.3), 1e-3);
  let previousPath = -1;
  for (let t = 0; t <= SAMPLE2D_T_MAX; t += 0.05) {
    const path = pathLength2DOfT(t);
    assert.ok(path >= previousPath);
    previousPath = path;
  }

  // Trend classification.
  assert.deepEqual(
    [motionTrend2D({ x: 1, y: 0 }, { x: 1, y: 0 }).speed, motionTrend2D({ x: 1, y: 0 }, { x: 1, y: 0 }).turn],
    ['speeding-up', 'straight'],
  );
  assert.equal(motionTrend2D({ x: 1, y: 0 }, { x: -1, y: 0 }).speed, 'slowing-down');
  assert.equal(motionTrend2D({ x: 1, y: 0 }, { x: 0, y: 1 }).turn, 'left');
  assert.equal(motionTrend2D({ x: 1, y: 0 }, { x: 0, y: 1 }).speed, 'constant');
  assert.equal(motionTrend2D({ x: 1, y: 0 }, { x: 0, y: -1 }).turn, 'right');
  assert.equal(motionTrend2D({ x: 0, y: 0 }, { x: 0, y: 0 }).speed, 'constant');
  assert.equal(motionTrend2D({ x: 0, y: 0 }, { x: 0, y: 2 }).speed, 'speeding-up');
  near(splitAcceleration({ x: 3, y: 4 }, { x: 3, y: 4 }).parallel, 5);
  near(splitAcceleration({ x: 3, y: 4 }, { x: -4, y: 3 }).perpendicular, 5);
}

// The top-down hedgehog on the 2D field: its nose, drawn pointing down the
// screen, is turned to point along the velocity in every direction.
{
  for (let deg = -180; deg < 180; deg += 5) {
    const theta = (deg * Math.PI) / 180;
    const vx = Math.cos(theta) * 2;
    const vy = Math.sin(theta) * 2;
    const turn = hedgehogTopdownHeading(vx, vy);
    // SVG rotate(turn) carries the screen-down nose (0, 1) to (-sin, cos); in
    // screen coordinates the velocity is (vx, -vy).
    near(-Math.sin(turn), Math.cos(theta), 1e-12);
    near(Math.cos(turn), -Math.sin(theta), 1e-12);
  }
  // Running right is a quarter turn anticlockwise on screen.
  near(hedgehogTopdownHeading(2, 0), -Math.PI / 2, 1e-12);
  // Stopped: holds the heading it had.
  assert.equal(hedgehogTopdownHeading(0, 0, 1.2), 1.2);

  // The figure eight walks round its tips and runs through the crossing.
  const tipSpeed = magnitude(velocityOfT2D(TIP_TIMES[0]));
  const crossingSpeed = magnitude(velocityOfT2D(CROSSING_TIMES[0]));
  assert.ok(tipSpeed < TOPDOWN_RUN_SPEED && crossingSpeed > TOPDOWN_RUN_SPEED);
  assert.equal(hedgehogTopdownGait(0, tipSpeed).gait, 'walk');
  assert.equal(hedgehogTopdownGait(0, crossingSpeed).gait, 'run');
  assert.equal(hedgehogTopdownGait(0, 0).frame, TOPDOWN_STAND_FRAME);
}

// Top-down hedgehog sheet: metadata matches the PNG, and every frame the gait
// asks for has its own cell.
{
  const bytes = readFileSync(new URL(`../../public${HEDGEHOG_TOPDOWN_SHEET_SRC}`, import.meta.url));
  assert.equal(bytes.subarray(1, 4).toString('ascii'), 'PNG');
  assert.equal(bytes.readUInt32BE(16), HEDGEHOG_TOPDOWN_SHEET_W, 'top-down sheet width should match');
  assert.equal(bytes.readUInt32BE(20), HEDGEHOG_TOPDOWN_SHEET_H, 'top-down sheet height should match');
  assert.ok(HEDGEHOG_TOPDOWN_GUTTER >= 1);

  const seen = new Set<string>();
  Object.entries(HEDGEHOG_TOPDOWN_CELLS).forEach(([name, cell]) => {
    assert.ok(cell.col < HEDGEHOG_TOPDOWN_SHEET_COLS && cell.row < HEDGEHOG_TOPDOWN_SHEET_ROWS, `${name} is off the sheet`);
    const key = `${cell.col},${cell.row}`;
    assert.ok(!seen.has(key), `two top-down frames share cell ${key}`);
    seen.add(key);
    const origin = topdownCellOrigin(cell);
    assert.ok(origin.x + HEDGEHOG_TOPDOWN_CELL + HEDGEHOG_TOPDOWN_GUTTER <= HEDGEHOG_TOPDOWN_SHEET_W);
    assert.ok(origin.y + HEDGEHOG_TOPDOWN_CELL + HEDGEHOG_TOPDOWN_GUTTER <= HEDGEHOG_TOPDOWN_SHEET_H);
  });
  [TOPDOWN_STAND_FRAME, ...TOPDOWN_WALK_CYCLE, ...TOPDOWN_RUN_CYCLE].forEach((name) => {
    assert.ok(name in HEDGEHOG_TOPDOWN_CELLS, `top-down gait frame ${name} has no cell`);
  });
}

// Projectile launcher: hits, flag relocation, and zooming out.
{
  assert.equal(isHit(50 + HIT_RADIUS_M, 50), true, 'a metre away still counts');
  assert.equal(isHit(50 - 0.4, 50), true);
  assert.equal(isHit(51.2, 50), false);

  // Relocated flags stay on the field and always move a noticeable distance.
  let seed = 7;
  const lcg = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 500; i += 1) {
    const current = TARGET_MIN_M + lcg() * (TARGET_MAX_M - TARGET_MIN_M);
    const next = nextTargetX(current, lcg);
    assert.ok(next >= TARGET_MIN_M && next <= TARGET_MAX_M, `flag at ${next} is off the field`);
    assert.ok(Math.abs(next - current) >= TARGET_MIN_JUMP_M, `flag only moved from ${current} to ${next}`);
  }
  // A random source stuck on one value still yields a legal, distant flag.
  near(nextTargetX(21, () => 0), TARGET_MAX_M);
  near(nextTargetX(99, () => 1), TARGET_MIN_M);

  // Zoom never shrinks, snaps to whole steps, and fits both far and tall shots.
  assert.equal(zoomedRange(BASE_RANGE_M, 60, 20, 0.5), BASE_RANGE_M, 'on screen: no zoom');
  const far = zoomedRange(BASE_RANGE_M, 130, 10, 0.5);
  assert.ok(far >= 130 && far % ZOOM_STEP_M === 0, `far shot range ${far}`);
  const tall = zoomedRange(BASE_RANGE_M, 20, 80, 0.5);
  assert.ok(tall * 0.5 >= 80, `tall shot range ${tall} leaves height ${tall * 0.5}`);
  assert.equal(zoomedRange(200, 10, 10, 0.5), 200, 'stays zoomed out until reset');

  assert.equal(gridStep(100), 10);
  assert.equal(gridStep(150), 20);
  assert.equal(gridStep(300), 50);
  assert.equal(gridStep(1000), 100);
}

// Launch decomposition geometry.
{
  near(launchComponents(20, 30).vx, 17.320508075688775, 1e-9);
  near(launchComponents(20, 30).vy, 10, 1e-9);
  assert.deepEqual(launchFromPointer(100, 0, 5), { angleDeg: 0, speed: 20 });
  assert.equal(launchFromPointer(-10, 50, 5).angleDeg, LAUNCH_ANGLE_MAX, 'behind the launcher pins to vertical');
  assert.equal(launchFromPointer(10, -10, 5).angleDeg, LAUNCH_ANGLE_MIN, 'below ground pins to horizontal');
  assert.equal(launchFromPointer(5000, 5000, 5).speed, LAUNCH_SPEED_MAX);
  near(launchFromPointer(30, 40, 5).speed, 10);
}


// Hedgehog sprite sheet. The art lives in a PNG, so what can be checked here is
// that the code's picture of the sheet matches the file on disk and that every
// pose the gait can ask for actually has a cell.
const sheetPath = new URL(`../../public${HEDGEHOG_SHEET_SRC}`, import.meta.url);
const sheetBytes = readFileSync(sheetPath);
assert.equal(sheetBytes.subarray(1, 4).toString('ascii'), 'PNG', 'sprite sheet should be a PNG');
// PNG IHDR puts width and height at byte 16 and 20, big-endian.
assert.equal(sheetBytes.readUInt32BE(16), HEDGEHOG_SHEET_W, 'sheet width should match the metadata');
assert.equal(sheetBytes.readUInt32BE(20), HEDGEHOG_SHEET_H, 'sheet height should match the metadata');
// The gutter is what stops one cell's feet bleeding into the cell above it, so
// the sheet has to be big enough to actually contain it.
assert.ok(HEDGEHOG_GUTTER >= 1);
assert.equal(
  HEDGEHOG_SHEET_W,
  HEDGEHOG_GUTTER + HEDGEHOG_SHEET_COLS * (HEDGEHOG_CELL_W + HEDGEHOG_GUTTER),
);
assert.equal(
  HEDGEHOG_SHEET_H,
  HEDGEHOG_GUTTER + HEDGEHOG_SHEET_ROWS * (HEDGEHOG_CELL_H + HEDGEHOG_GUTTER),
);

const cellNames = Object.keys(HEDGEHOG_CELLS) as HedgehogFrameName[];
assert.equal(cellNames.length, 19, 'four walking, four running, three braking, eight curled');

const occupied = new Set<string>();
cellNames.forEach((name) => {
  const cell = HEDGEHOG_CELLS[name];
  assert.ok(cell.col >= 0 && cell.col < HEDGEHOG_SHEET_COLS, `${name} column is off the sheet`);
  assert.ok(cell.row >= 0 && cell.row < HEDGEHOG_SHEET_ROWS, `${name} row is off the sheet`);
  const key = `${cell.col},${cell.row}`;
  assert.ok(!occupied.has(key), `two frames share cell ${key}`);
  occupied.add(key);

  // Every cell, gutter included, has to sit inside the image.
  const origin = cellOrigin(cell);
  assert.ok(origin.x >= HEDGEHOG_GUTTER && origin.y >= HEDGEHOG_GUTTER);
  assert.ok(
    origin.x + HEDGEHOG_CELL_W + HEDGEHOG_GUTTER <= HEDGEHOG_SHEET_W,
    `${name} runs past the right edge`,
  );
  assert.ok(
    origin.y + HEDGEHOG_CELL_H + HEDGEHOG_GUTTER <= HEDGEHOG_SHEET_H,
    `${name} runs past the bottom edge`,
  );
});

// No two cells may touch: a gutter of at least one pixel has to separate every
// pair, or a sprite's feet end up sampled into its neighbour.
cellNames.forEach((a) => {
  cellNames.forEach((b) => {
    if (a === b) return;
    const oa = cellOrigin(HEDGEHOG_CELLS[a]);
    const ob = cellOrigin(HEDGEHOG_CELLS[b]);
    const gapX = Math.max(oa.x - (ob.x + HEDGEHOG_CELL_W), ob.x - (oa.x + HEDGEHOG_CELL_W));
    const gapY = Math.max(oa.y - (ob.y + HEDGEHOG_CELL_H), ob.y - (oa.y + HEDGEHOG_CELL_H));
    assert.ok(
      gapX >= HEDGEHOG_GUTTER || gapY >= HEDGEHOG_GUTTER,
      `${a} and ${b} are not separated by a gutter`,
    );
  });
});

// The gait module names its frames independently of the sheet; they must agree.
[...WALK_CYCLE, ...RUN_CYCLE, BRAKE_FRAME, STAND_FRAME, ROLL_FRAME].forEach((name) => {
  assert.ok(name in HEDGEHOG_CELLS, `gait frame ${name} has no cell on the sheet`);
});
assert.equal(STAND_FRAME, HEDGEHOG_STAND_FRAME);

// Stride phase advances with distance and wraps cleanly.
assert.equal(strideIndex(0, WALK_STRIDE), 0);
assert.equal(strideIndex(WALK_STRIDE / 4, WALK_STRIDE), 1);
assert.equal(strideIndex(WALK_STRIDE / 2, WALK_STRIDE), 2);
assert.equal(strideIndex(WALK_STRIDE, WALK_STRIDE), 0);
assert.equal(strideIndex(WALK_STRIDE * 3, WALK_STRIDE), 0);

// A running hedgehog covers more ground per stride, so at one fixed distance the
// two gaits sit at different points in their cycles.
assert.ok(RUN_STRIDE > WALK_STRIDE);

// Standing still: feet stop, and the last facing is kept rather than snapping.
const parked = hedgehogGait({
  distance: 4,
  velocity: 0,
  acceleration: 0.5,
  previousFacing: -1,
});
assert.equal(parked.frame, STAND_FRAME);
assert.equal(parked.gait, 'stand');
assert.equal(parked.facing, -1);

// Facing follows the sign of the velocity once it is clearly moving.
assert.equal(hedgehogGait({ distance: 0, velocity: 2, acceleration: 0 }).facing, 1);
assert.equal(hedgehogGait({ distance: 0, velocity: -2, acceleration: 0 }).facing, -1);

// Speed picks the gait: an amble walks, a dash runs.
const ambling = hedgehogGait({ distance: 0, velocity: 0.8, acceleration: 0 });
assert.equal(ambling.gait, 'walk');
assert.ok(WALK_CYCLE.includes(ambling.frame));

const dashing = hedgehogGait({ distance: 0, velocity: RUN_SPEED + 0.5, acceleration: 0 });
assert.equal(dashing.gait, 'run');
assert.ok(RUN_CYCLE.includes(dashing.frame));

// Slowing down at speed keeps running; slowing near the turnaround braces.
const fastAndSlowing = hedgehogGait({ distance: 0, velocity: 3, acceleration: -1.6 });
assert.ok(fastAndSlowing.slowing);
assert.equal(fastAndSlowing.gait, 'run');

const aboutToTurn = hedgehogGait({ distance: 0, velocity: 0.4, acceleration: -1.6 });
assert.equal(aboutToTurn.gait, 'brake');
assert.equal(aboutToTurn.frame, BRAKE_FRAME);
assert.ok(aboutToTurn.slowing);

// Speeding up never braces, however slow it is going.
const creepingUp = hedgehogGait({ distance: 0, velocity: 0.4, acceleration: 1.6 });
assert.equal(creepingUp.slowing, false);
assert.notEqual(creepingUp.gait, 'brake');

// One held brace pose, so braking looks identical whichever way it faces.
const brakingRight = hedgehogGait({ distance: 0, velocity: 0.4, acceleration: -1.6 });
const brakingLeft = hedgehogGait({ distance: 0, velocity: -0.4, acceleration: 1.6 });
assert.equal(brakingRight.frame, brakingLeft.frame);
assert.equal(brakingRight.facing, 1);
assert.equal(brakingLeft.facing, -1);
// ...and it does not change as the hedgehog winds down to a stop.
[0.8, 0.5, 0.25, 0.13].forEach((speed) => {
  assert.equal(hedgehogGait({ distance: 0, velocity: speed, acceleration: -1.6 }).frame, BRAKE_FRAME);
});

assert.ok(IDLE_SPEED < BRACE_SPEED);
assert.ok(BRACE_SPEED < RUN_SPEED);
assert.ok(RUN_SPEED < ROLL_SPEED);

// Past a flat sprint the legs give up and the hedgehog curls into a ball. Only
// the stop-in-zones challenge gets this fast; the lesson's motion never does.
const sprinting = hedgehogGait({ distance: 3, velocity: ROLL_SPEED - 0.1, acceleration: 0 });
assert.equal(sprinting.gait, 'run');

const rolling = hedgehogGait({ distance: 3, velocity: ROLL_SPEED + 2, acceleration: 0 });
assert.equal(rolling.gait, 'roll');
assert.equal(rolling.frame, ROLL_FRAME);
assert.equal(hedgehogGait({ distance: 3, velocity: -(ROLL_SPEED + 2), acceleration: 0 }).gait, 'roll');
// Braking still wins when it is nearly stopped, whatever it was doing before.
assert.equal(hedgehogGait({ distance: 3, velocity: 0.4, acceleration: -3 }).gait, 'brake');
assert.ok(velocityOfT(SAMPLE_T_MAX) < ROLL_SPEED, 'the lesson motion never rolls');

// Rolling without slipping: one radius of travel is one radian of turn, and
// rolling back over the same ground unwinds the spin exactly.
assert.ok(HEDGEHOG_ROLL_RADIUS > 0);
near(rollAngle(0, 0.4), 0);
near(rollAngle(0.4, 0.4), 1);
near(rollAngle(2 * Math.PI * 0.4, 0.4), Math.PI * 2);
near(rollAngle(-1.2, 0.4), -3);
near(rollAngle(1.2, 0.4) + rollAngle(-1.2, 0.4), 0, 1e-12);

// The ball's frame and quarter turns together come within half a step of the angle
// asked for, whichever way it has rolled and however far.
for (let angle = -20; angle <= 20; angle += 0.037) {
  const { frame, quarterTurns } = rollPose(angle);
  const drawn = (quarterTurns * Math.PI) / 2 + ((Number(frame.slice(4)) - 1) * Math.PI) / 16;
  const off = Math.abs(((((drawn - angle + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI);
  assert.ok(off <= Math.PI / 32 + 1e-9, `rolled ${angle} but drawn at ${drawn}`);
}

// Path length is distance, not displacement: monotonic, and larger than the net
// displacement across the stretch where the sample motion doubles back.
let previousPath = -1;
for (let t = 0; t <= SAMPLE_T_MAX; t += 0.25) {
  const value = pathLengthOfT(t);
  assert.ok(value >= previousPath, `path length should not decrease at t=${t}`);
  previousPath = value;
}
near(pathLengthOfT(SAMPLE_T_MIN), 0);

// Across the opening cruise the motion never reverses, so distance equals the
// magnitude of the displacement.
near(pathLengthOfT(TURN_START), Math.abs(positionOfT(TURN_START) - positionOfT(0)), 1e-3);

// Over the whole cycle it doubles back, so the ground covered exceeds the ten
// metres of net displacement.
near(pathLengthOfT(SAMPLE_T_MAX), SAMPLE_PATH_LENGTH, 1e-9);

// Over the full run it reverses once, so distance exceeds displacement.
assert.ok(
  pathLengthOfT(SAMPLE_T_MAX) >
    Math.abs(positionOfT(SAMPLE_T_MAX) - positionOfT(SAMPLE_T_MIN)) + 1,
);

// Readouts across these widgets format signed quantities, and several of them
// pass through zero: the acceleration at the top of the turn, the velocity at a
// turnaround. None of them may render as "-0.00".
assert.equal(fixed(-1e-16), '0.00');
assert.equal(fixed(-0.0001), '0.00');
assert.equal(fixed(-0), '0.00');
assert.equal(fixed(0), '0.00');
assert.equal(fixed(-0.006), '-0.01');
assert.equal(fixed(2.4), '2.40');
assert.equal(fixed(-1.605), '-1.60');
assert.equal(fixed(-0.04, 1), '0.0');
assert.equal(accelerationOfT((TURN_START + TURN_END) / 2) <= 0, true);
assert.equal(fixed(accelerationOfT((TURN_START + TURN_END) / 2)), '0.00');

// Stopwatch dial. The hand sweeps once across the whole run, clockwise from
// twelve o'clock, and the dial wraps rather than clamps because the motion it
// scrubs is a closed cycle.
near(timeToAngle(0, 10), 0);
near(timeToAngle(2.5, 10), TAU / 4);
near(timeToAngle(5, 10), Math.PI);
near(timeToAngle(10, 10), TAU);

// Pointer offsets are screen coordinates, so y grows downward.
near(pointerToTime(0, -50, 10), 0, 1e-9); // straight up
near(pointerToTime(50, 0, 10), 2.5, 1e-9); // right
near(pointerToTime(0, 50, 10), 5, 1e-9); // straight down
near(pointerToTime(-50, 0, 10), 7.5, 1e-9); // left
// Distance from the centre does not matter, only direction.
near(pointerToTime(7, 0, 10), pointerToTime(140, 0, 10), 1e-12);

// Stepping off either end comes back round rather than sticking.
near(wrapTime(10.1, 10), 0.1, 1e-9);
near(wrapTime(-0.1, 10), 9.9, 1e-9);
near(wrapTime(0, 10), 0);
near(wrapTime(9.9, 10), 9.9, 1e-9);
// Wrapping lands on a matching velocity, which is what makes the seam invisible.
near(velocityOfT(wrapTime(-0.0001, 10)), velocityOfT(0), 1e-3);


// Area strips. Whatever the strip count, a constant velocity is reproduced
// exactly - the special case the whole strip picture is built on.
const constantStrips = stripsUnder(() => 2.4, 0, 10, 7);
near(constantStrips.total, 24, 1e-12);
near(constantStrips.width, 10 / 7);
assert.equal(constantStrips.strips.length, 7);
near(constantStrips.strips[6].to, 10, 1e-12);

// Counts below one or between integers fall back to whole strips.
assert.equal(stripsUnder(velocityOfT, 0, 10, 0).strips.length, 1);
assert.equal(stripsUnder(velocityOfT, 0, 10, 3.7).strips.length, 3);

// A strip sitting under the leftward stretch of the run subtracts.
assert.equal(stripsUnder(velocityOfT, 4, 5, 1).strips[0].area < 0, true);
assert.equal(stripsUnder(velocityOfT, 4, 5, 1, { signed: false }).strips[0].area > 0, true);

// Narrower strips close on the exact displacement, which is what the interactive
// in the lesson asks the reader to watch happen.
const coarseStrips = stripsUnder(velocityOfT, SAMPLE_T_MIN, SAMPLE_T_MAX, 5);
const fineStrips = stripsUnder(velocityOfT, SAMPLE_T_MIN, SAMPLE_T_MAX, 400);
const exactDisplacement = areaUnderVelocity(SAMPLE_T_MIN, SAMPLE_T_MAX);
assert.equal(
  Math.abs(fineStrips.total - exactDisplacement) < Math.abs(coarseStrips.total - exactDisplacement),
  true,
);
near(fineStrips.total, exactDisplacement, 0.05);

// Dropping the signs turns the same strips into distance travelled, which is
// larger because the motion doubles back.
const distanceStrips = stripsUnder(velocityOfT, SAMPLE_T_MIN, SAMPLE_T_MAX, 400, { signed: false });
near(distanceStrips.total, SAMPLE_PATH_LENGTH, 0.05);
assert.equal(distanceStrips.total > fineStrips.total, true);

console.log('Kinematics helper tests passed.');

// --- Video analysis ---------------------------------------------------------

const videoCalibration = (overrides: Partial<Calibration> = {}): Calibration => ({
  // A 300 px ruler declared to be 1.5 m long: 0.005 m per pixel.
  scaleFrom: { px: 100, py: 400 },
  scaleTo: { px: 400, py: 400 },
  scaleLengthMeters: 1.5,
  origin: { px: 100, py: 400 },
  axisAngleDeg: 0,
  positionUncertaintyPx: 2,
  ...overrides,
});

const requireFrame = (calibration: Calibration): CoordinateFrame => {
  const frame = frameFromCalibration(calibration);
  if (!frame) throw new Error('calibration should produce a coordinate frame');
  return frame;
};

near(requireFrame(videoCalibration()).metersPerPixel, 0.005);
// A ruler with no length, or no declared length, is not a calibration.
assert.equal(
  frameFromCalibration(videoCalibration({ scaleTo: { px: 100, py: 400 } })),
  null,
);
assert.equal(frameFromCalibration(videoCalibration({ scaleLengthMeters: 0 })), null);

// Video y grows downward and physics y grows upward, so a point higher up the
// frame is at positive y.
{
  const frame = requireFrame(videoCalibration());
  const above = toPhysical(frame, { px: 100, py: 300 });
  near(above.x, 0);
  near(above.y, 0.5);
  const atOrigin = toPhysical(frame, { px: 100, py: 400 });
  near(atOrigin.x, 0);
  near(atOrigin.y, 0);
}

// The pixel transform round-trips at every axis angle, and it is an isometry —
// distances do not depend on how the axes are tilted, which is what justifies
// drawing one isotropic error bar per point.
for (const axisAngleDeg of [0, 30, -45, 90, 180]) {
  const frame = requireFrame(videoCalibration({ axisAngleDeg }));
  const samples = [
    { px: 100, py: 400 },
    { px: 250, py: 120 },
    { px: 620, py: 455 },
  ];
  samples.forEach((pixel) => {
    const round = toPixel(frame, toPhysical(frame, pixel));
    near(round.px, pixel.px);
    near(round.py, pixel.py);
  });
  const first = toPhysical(frame, samples[1]);
  const second = toPhysical(frame, samples[2]);
  near(
    Math.hypot(first.x - second.x, first.y - second.y),
    Math.hypot(samples[1].px - samples[2].px, samples[1].py - samples[2].py) * 0.005,
  );
}

// Tilting the axes by 90 degrees points physical +x straight up the screen.
{
  const frame = requireFrame(videoCalibration({ axisAngleDeg: 90 }));
  const above = toPhysical(frame, { px: 100, py: 300 });
  near(above.x, 0.5);
  near(above.y, 0);
}

// A point lying along a 30-degree incline has no perpendicular offset once the
// axes are tilted to match the incline.
{
  const frame = requireFrame(videoCalibration({ axisAngleDeg: 30 }));
  const alongSlope = toPhysical(frame, {
    px: 100 + 200 * Math.cos(Math.PI / 6),
    py: 400 - 200 * Math.sin(Math.PI / 6),
  });
  near(alongSlope.x, 200 * 0.005);
  near(alongSlope.y, 0, 1e-12);
}

const videoPoints = (
  frame: CoordinateFrame,
  times: readonly number[],
  motion: (t: number) => { x: number; y: number },
): TrackedPoint[] =>
  times.map((time, i) => ({
    id: i,
    time,
    exactTime: true,
    pixel: toPixel(frame, motion(time)),
  }));

// The three-point stencil is exact for a quadratic, so a synthetic
// x(t) = 1 + 2t + 3t^2 must come back with velocity 2 + 6t at every interior
// sample.
{
  const frame = requireFrame(videoCalibration());
  const times = Array.from({ length: 21 }, (_, i) => i / 30);
  const motion = (t: number) => ({ x: 1 + 2 * t + 3 * t * t, y: 0 });
  const samples = deriveSeries(videoPoints(frame, times, motion), frame, 2, 30);

  assert.equal(samples.length, 21);
  for (let i = 1; i < samples.length - 1; i += 1) {
    near(samples[i].x, motion(times[i]).x, 1e-9);
    near(samples[i].vx as number, 2 + 6 * times[i], 1e-9);
    near(samples[i].vy as number, 0, 1e-9);
  }

  // Endpoints carry no derivative at all, rather than a noisy one-sided guess.
  assert.equal(samples[0].vx, null);
  assert.equal(samples[0].sigmaVx, null);
  assert.equal(samples[samples.length - 1].vx, null);
  assert.equal(samples[samples.length - 1].sigmaVx, null);

  // Uncertainty propagation through the uniform-spacing stencils.
  const sigma = 2 * 0.005;
  const h = 1 / 30;
  near(samples[1].sigmaVx as number, (sigma * Math.SQRT2) / (2 * h), 1e-12);
  near(samples[1].sigmaX, sigma, 1e-15);
  near(samples[1].sigmaY, sigma, 1e-15);

  // Frame indices are derived, so they follow the frame rate rather than being
  // baked in when the point was marked.
  assert.equal(samples[7].frame, 7);
  assert.equal(deriveSeries(videoPoints(frame, times, motion), frame, 2, 60)[7].frame, 14);
}

// Acceleration is deliberately not derived point by point: the second
// difference of hand-clicked positions is mostly click noise, and a column of it
// invites students to read that noise instead of fitting the positions.
{
  const frame = requireFrame(videoCalibration());
  const samples = deriveSeries(
    videoPoints(frame, [0, 1 / 30, 2 / 30], (t) => ({ x: t * t, y: 0 })),
    frame,
    2,
    30,
  );
  assert.equal('ax' in samples[1], false, 'no per-point acceleration is exposed');
  assert.equal('ay' in samples[1], false);
  assert.equal(sampleValue(samples[1], 'x') !== null, true);
}

// Isotropy: the position uncertainty is the same on both axes at any tilt.
for (const axisAngleDeg of [0, 17, -80, 135]) {
  const frame = requireFrame(videoCalibration({ axisAngleDeg }));
  const samples = deriveSeries(
    videoPoints(frame, [0, 1 / 30, 2 / 30], (t) => ({ x: t, y: 2 * t })),
    frame,
    3,
    30,
  );
  near(samples[1].sigmaX, 3 * 0.005, 1e-15);
  near(samples[1].sigmaY, 3 * 0.005, 1e-15);
}

// Unevenly spaced samples are the normal case — a skipped frame, a seek that
// lands early. The naive centred difference would report the derivative at the
// midpoint of the outer pair (t = 0.2) instead of at the sample (t = 0.1).
{
  const frame = requireFrame(videoCalibration());
  const motion = (t: number) => ({ x: 1 + 2 * t + 3 * t * t, y: 0 });
  const samples = deriveSeries(videoPoints(frame, [0, 0.1, 0.4], motion), frame, 2, 30);
  const naive = (motion(0.4).x - motion(0).x) / 0.4;
  near(samples[1].vx as number, 2 + 6 * 0.1, 1e-9);
  near(naive, 2 + 6 * 0.2, 1e-12);
  assert.ok(
    Math.abs((samples[1].vx as number) - naive) > 0.1,
    'the non-uniform stencil must not collapse to the naive centred difference',
  );
}

// Frame rate estimation from measured presentation times.
{
  const evenly = (fps: number, count = 10) =>
    Array.from({ length: count }, (_, i) => i / fps);

  const thirty = estimateFrameRate(evenly(30));
  assert.equal(thirty?.fps, 30);
  assert.equal(thirty?.snapped, true);
  assert.equal(thirty?.sampleCount, 9);

  // 59.94 and 60 are 0.1% apart and not separable from a short sample; the
  // documented tie rule prefers the integer rate.
  const broadcast = estimateFrameRate(evenly(59.94));
  assert.equal(broadcast?.snapped, true);
  assert.equal(broadcast?.fps, 60);
  near(broadcast?.measuredFps as number, 59.94, 1e-9);

  // One dropped frame doubles a single gap; the median shrugs it off.
  const dropped = estimateFrameRate([0, 1 / 30, 2 / 30, 4 / 30, 5 / 30, 6 / 30]);
  assert.equal(dropped?.fps, 30);

  assert.equal(estimateFrameRate([]), null);
  assert.equal(estimateFrameRate([0.5]), null);
  // Duplicate and out-of-order timestamps are filtered rather than trusted.
  assert.equal(estimateFrameRate([1 / 30, 0, 0, 1 / 30])?.fps, 30);

  // A rate that is not standard is reported honestly instead of forced onto the
  // nearest familiar number.
  const odd = estimateFrameRate(evenly(17.3));
  assert.equal(odd?.snapped, false);
  near(odd?.fps as number, 17.3, 1e-9);
}

assert.equal(frameIndexForTime(0.0333, 30), 1);
assert.equal(frameIndexForTime(0, 30), 0);
near(timeForFrameIndex(1, 30), 1 / 30);

// The round trip the frame stepper stands on: a frame's own start time must
// always map back to that frame. Handing this function a mid-frame seek target
// instead rounds up, which makes every step advance two frames.
for (const fps of [24, 25, 29.97, 30, 59.94, 60, 120]) {
  for (let k = 0; k < 400; k += 7) {
    assert.equal(
      frameIndexForTime(timeForFrameIndex(k, fps), fps),
      k,
      `frame ${k} at ${fps} fps should round-trip`,
    );
  }
  // Documenting the trap rather than tolerating it: the midpoint does not.
  assert.equal(frameIndexForTime((3 + 0.5) / fps, fps), 4);
}

// Marking a frame twice replaces the earlier point instead of stacking a
// duplicate, and the list stays sorted by time.
{
  const first: TrackedPoint = { id: 1, time: 0, exactTime: true, pixel: { px: 10, py: 10 } };
  const second: TrackedPoint = { id: 2, time: 2 / 30, exactTime: true, pixel: { px: 20, py: 20 } };
  const remark: TrackedPoint = { id: 3, time: 2 / 30, exactTime: true, pixel: { px: 99, py: 99 } };
  const middle: TrackedPoint = { id: 4, time: 1 / 30, exactTime: true, pixel: { px: 15, py: 15 } };

  let points = upsertPoint(upsertPoint([], first, 30), second, 30);
  assert.equal(points.length, 2);
  points = upsertPoint(points, remark, 30);
  assert.equal(points.length, 2);
  assert.equal(points[1].pixel.px, 99);
  points = upsertPoint(points, middle, 30);
  assert.deepEqual(
    points.map((point) => point.id),
    [1, 4, 3],
  );
}

// Serialisation.
{
  const frame = requireFrame(videoCalibration());
  const ball = deriveSeries(
    videoPoints(frame, [0, 1 / 30, 2 / 30, 3 / 30], (t) => ({ x: t, y: 1 - 4.9 * t * t })),
    frame,
    2,
    30,
  );

  const tsv = serializeTracks([{ label: 'Ball', samples: ball }], {
    delimiter: '\t',
    columns: ['frame', 'time', 'x', 'y', 'vx'],
    layout: 'wide',
  });
  const lines = tsv.split('\n');
  assert.equal(lines.length, 5, 'header plus one row per point');
  assert.equal(tsv.endsWith('\n'), false, 'no trailing newline to paste as a blank row');
  // A single track needs no label prefix on its columns.
  assert.deepEqual(lines[0].split('\t'), ['frame', 't (s)', 'x (m)', 'y (m)', 'vx (m/s)']);
  assert.equal(lines[1].split('\t')[0], '0');
  // The endpoint velocity is blank, not a zero that would read as a measurement.
  assert.equal(lines[1].split('\t')[4], '');
  assert.equal(lines[4].split('\t')[4], '');
  assert.ok(lines[2].split('\t')[4].length > 0, 'interior rows do carry a velocity');

  // Two tracks marked on overlapping but different frames align on the shared
  // frame column, with blanks where a track has no point.
  const cart = deriveSeries(
    videoPoints(frame, [2 / 30, 3 / 30, 4 / 30], (t) => ({ x: 2 * t, y: 0 })),
    frame,
    2,
    30,
  );
  const wide = serializeTracks(
    [
      { label: 'Ball', samples: ball },
      { label: 'Cart', samples: cart },
    ],
    { delimiter: '\t', columns: ['frame', 'time', 'x'], layout: 'wide' },
  );
  const wideLines = wide.split('\n');
  assert.equal(wideLines.length, 6, 'five distinct frames plus the header');
  assert.deepEqual(wideLines[0].split('\t'), [
    'frame',
    'Ball: t (s)',
    'Ball: x (m)',
    'Cart: t (s)',
    'Cart: x (m)',
  ]);
  // Frame 0 has a ball reading and no cart reading; frame 4 is the other way up.
  assert.equal(wideLines[1].split('\t')[3], '');
  assert.equal(wideLines[5].split('\t')[1], '');
  assert.ok(wideLines[5].split('\t')[3].length > 0);

  // The "raw" checkbox appends frame, px and py after the physics, and the
  // export has to honour that rather than hoisting frame to the front. It stays
  // one shared column — it is what aligns several objects onto a row — but it
  // sits where the caller put it.
  {
    const NEWLINE = String.fromCharCode(10);
    const TAB = String.fromCharCode(9);
    const trailing = serializeTracks([{ label: 'Ball', samples: ball }], {
      delimiter: ',',
      columns: ['time', 'x', 'y', 'px', 'py', 'frame'],
      layout: 'wide',
    });
    assert.deepEqual(trailing.split(NEWLINE)[0].split(','), [
      't (s)',
      'x (m)',
      'y (m)',
      'px (px)',
      'py (px)',
      'frame',
    ]);
    // The frame number is still the real index, just in the last column now.
    assert.equal(trailing.split(NEWLINE)[1].split(',').at(-1), '0');
    assert.equal(trailing.split(NEWLINE)[2].split(',').at(-1), '1');

    // Two objects still align on that one trailing column.
    const pair = serializeTracks(
      [
        { label: 'Ball', samples: ball },
        { label: 'Cart', samples: cart },
      ],
      { delimiter: '	', columns: ['time', 'x', 'frame'], layout: 'wide' },
    );
    assert.deepEqual(pair.split(NEWLINE)[0].split(TAB), [
      'Ball: t (s)',
      'Ball: x (m)',
      'Cart: t (s)',
      'Cart: x (m)',
      'frame',
    ]);
    assert.equal(pair.split(NEWLINE).length, 6, 'five distinct frames plus the header');

    // Leading frame is unchanged: it leads only when asked for first.
    const leading = serializeTracks([{ label: 'Ball', samples: ball }], {
      delimiter: ',',
      columns: ['frame', 'time', 'x'],
      layout: 'wide',
    });
    assert.deepEqual(leading.split(NEWLINE)[0].split(','), ['frame', 't (s)', 'x (m)']);

    // The long layout has no shared column at all, so order is simply kept.
    const long = serializeTracks([{ label: 'Ball', samples: ball }], {
      delimiter: ',',
      columns: ['time', 'x', 'px', 'py', 'frame'],
      layout: 'long',
    });
    assert.deepEqual(long.split(NEWLINE)[0].split(','), [
      'track',
      't (s)',
      'x (m)',
      'px (px)',
      'py (px)',
      'frame',
    ]);
  }

  // Student-typed labels are data, and they end up in the output. CSV quotes
  // them properly; TSV, which has no quoting mechanism, neutralises separators.
  const awkward = [{ label: 'Ball, "red"\ttwo', samples: ball.slice(0, 2) }];
  const csv = serializeTracks(awkward, {
    delimiter: ',',
    columns: ['time', 'x'],
    layout: 'long',
  });
  assert.equal(csv.split('\n')[1].startsWith('"Ball, ""red""\ttwo",'), true);
  const tabbed = serializeTracks(awkward, {
    delimiter: '\t',
    columns: ['time', 'x'],
    layout: 'long',
  });
  assert.equal(tabbed.split('\n')[1].split('\t')[0], 'Ball, "red" two');
  assert.deepEqual(tabbed.split('\n')[0].split('\t'), ['track', 't (s)', 'x (m)']);
}

// Reading a quadratic position fit as physics: the acceleration is twice the
// leading coefficient, and so is its uncertainty.
{
  const times = Array.from({ length: 12 }, (_, i) => i / 30);
  const drop = times.map((t) => ({ x: t, y: 1.2 + 0.4 * t - 4.9 * t * t, sigma: 0.01 }));
  const result = fitPolynomial(drop, 2);
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error('unreachable');
  const motion = kinematicsFromQuadratic(result.fit);
  near(motion.acceleration.value, -9.8, 1e-6);
  near(motion.initialVelocity.value, 0.4, 1e-6);
  near(motion.initialPosition.value, 1.2, 1e-6);
  near(motion.acceleration.uncertainty, 2 * result.fit.uncertainties[2], 1e-15);
  assert.ok(motion.acceleration.uncertainty > 0);
  assert.equal(typeof formatMeasurement(motion.acceleration), 'string');
}

// Axis ticks land on a 1 / 2 / 5 ladder inside the requested range, and a
// degenerate range still produces an axis instead of dividing by zero.
{
  const mantissaOf = (step: number) => step / 10 ** Math.floor(Math.log10(step));
  for (const [min, max] of [
    [0, 1],
    [-0.35, 0.35],
    [0, 9800],
    [1.4, 1.9],
  ]) {
    const ticks = niceTicks(min, max);
    assert.ok(ticks.length >= 3 && ticks.length <= 12, `tick count for ${min}..${max}`);
    ticks.forEach((tick) => assert.ok(tick >= min - 1e-9 && tick <= max + 1e-9));
    const mantissa = mantissaOf(ticks[1] - ticks[0]);
    assert.ok(
      [1, 2, 5].some((allowed) => Math.abs(mantissa - allowed) < 1e-6),
      `step mantissa ${mantissa} should be 1, 2, or 5`,
    );
  }
  assert.ok(niceTicks(4, 4).length > 0);
  assert.ok(niceTicks(0, 0).length > 0);
  assert.deepEqual(niceTicks(Number.NaN, 1), []);
}

// --- Guided tutorial script ---------------------------------------------

// The state the lab is in the moment the sample clip finishes loading.
const freshTutorialProgress = (): TutorialProgress => ({
  mode: 'calibrate',
  scaleMoved: false,
  scaleLengthMeters: 1,
  originMoved: false,
  pointCount: 0,
  plotY: ['y'],
  fitModel: 'none',
  fitQuantity: 'y',
});

// The script only holds together if no step is already satisfied when the tour
// starts. A step whose condition is true on arrival auto-advances past itself,
// and the student sees a card flash by rather than an instruction — so this is
// the invariant worth guarding, not the prose.
{
  const fresh = freshTutorialProgress();
  TUTORIAL_STEPS.forEach((step) => {
    assert.equal(
      step.isComplete?.(fresh) ?? false,
      false,
      `step "${step.id}" is already complete before the student does anything`,
    );
  });
}

// Every step is a usable card: unique id, a title, and something to read.
{
  const ids = TUTORIAL_STEPS.map((step) => step.id);
  assert.equal(new Set(ids).size, ids.length, 'tutorial step ids must be unique');
  TUTORIAL_STEPS.forEach((step) => {
    // A title is optional — most steps let the body speak for itself — but a
    // title made only of whitespace would render an empty heading.
    assert.equal(step.title, step.title.trim(), `step "${step.id}" has a padded title`);
    assert.ok(step.body.length > 0, `step "${step.id}" needs body copy`);
    step.body.forEach((paragraph) => assert.ok(paragraph.trim().length > 0));
  });
}

// Seeks stay inside the clip, so a step can never park the tour on a frame that
// does not exist.
{
  TUTORIAL_STEPS.forEach((step) => {
    if (step.seekToFrame === undefined) return;
    assert.ok(
      step.seekToFrame >= 0 && step.seekToFrame < TUTORIAL_FRAME_COUNT,
      `step "${step.id}" seeks outside the clip`,
    );
  });
  assert.ok(TUTORIAL_SCALE_FRAME >= 0 && TUTORIAL_SCALE_FRAME < TUTORIAL_FRAME_COUNT);
}

// Each waiting step does finish once the student has done the thing it asks
// for, so the tour cannot dead-end on a condition nothing can satisfy.
{
  const done: TutorialProgress = {
    mode: 'mark',
    scaleMoved: true,
    scaleLengthMeters: 2,
    originMoved: true,
    pointCount: TUTORIAL_TARGET_POINTS,
    plotY: ['x'],
    fitModel: 'quadratic',
    fitQuantity: 'x',
  };
  const satisfiable = TUTORIAL_STEPS.filter((step) => step.isComplete);
  assert.ok(satisfiable.length >= 5, 'the tour should be mostly do-it-yourself');
  satisfiable.forEach((step) => {
    // `mode` is the one field a single end state cannot hold for every step at
    // once, so those are checked against their own mode.
    const progress =
      step.id === 'origin-mode' ? { ...done, mode: 'origin' as const } : done;
    assert.equal(step.isComplete!(progress), true, `step "${step.id}" can never complete`);
  });
}

// Order matters more than any individual step: marking before there is a scale
// or an origin produces a table of numbers that all have to be thrown away.
{
  const indexOf = (id: string) => TUTORIAL_STEPS.findIndex((step) => step.id === id);
  const marking = indexOf('mark-points');
  assert.ok(indexOf('scale-drag') < marking, 'the scale must be set before marking');
  assert.ok(indexOf('scale-length') < marking, 'the ruler length must be set before marking');
  assert.ok(indexOf('origin-click') < marking, 'the origin must be placed before marking');
  assert.ok(indexOf('frame-rate') < marking, 'the frame rate must be settled before marking');
  assert.ok(indexOf('fit') > marking, 'there is nothing to fit before marking');

  const markStep = TUTORIAL_STEPS[marking];
  assert.equal(markStep.setMode, 'mark');
  assert.equal(markStep.setStepFrames, TUTORIAL_STEP_FRAMES);
  // Skipping ahead with Next must still leave the lab in the state the step
  // describes, which is why the mode is applied on entry rather than assumed.
  assert.equal(TUTORIAL_STEPS[indexOf('scale-drag')].setMode, 'calibrate');
  assert.equal(TUTORIAL_STEPS[indexOf('origin-click')].setMode, 'origin');
}

// The live counter under the marking step reads as progress, not as a target.
{
  const markStep = TUTORIAL_STEPS.find((step) => step.id === 'mark-points')!;
  const status = markStep.status!({ ...freshTutorialProgress(), pointCount: 3 });
  assert.ok(status !== null && status.includes('3') && status.includes(String(TUTORIAL_TARGET_POINTS)));
}

// Index arithmetic survives the coach advancing from a timer around an exit.
{
  assert.equal(clampTutorialIndex(-4), 0);
  assert.equal(clampTutorialIndex(0), 0);
  assert.equal(clampTutorialIndex(TUTORIAL_STEPS.length + 10), TUTORIAL_STEPS.length - 1);
  assert.equal(isLastTutorialStep(TUTORIAL_STEPS.length - 1), true);
  assert.equal(isLastTutorialStep(0), false);
}

// Every control a step points at is really marked in the components. A renamed
// or dropped `data-tour` leaves the tour dimming the screen around nothing.
{
  const sources = [
    'src/components/kinematics/VideoAnalysisLab.tsx',
    'src/components/kinematics/videoAnalysis/ModeControls.tsx',
    'src/components/kinematics/videoAnalysis/TransportBar.tsx',
    'src/components/kinematics/videoAnalysis/VideoStage.tsx',
  ]
    .map((path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'))
    .join(' ');

  const anchors = new Set(
    TUTORIAL_STEPS.map((step) => step.anchor).filter((anchor): anchor is TutorialAnchor => anchor !== null),
  );
  assert.ok(anchors.size > 0);
  anchors.forEach((anchor) => {
    // The mode buttons build their attribute from the mode name, so they are
    // matched against the template rather than a literal.
    const found = anchor.startsWith('mode-') && anchor !== 'mode-row'
      ? sources.includes('data-tour={`mode-${entry.value}`}')
      : sources.includes(`data-tour="${anchor}"`);
    assert.ok(found, `no data-tour="${anchor}" in the lab components`);
  });
}

// --- Fit summary and saved-plot caption ---------------------------------

// Constant acceleration, sampled exactly, so the coefficients are known: this
// is x = 1 + 2t + 3t², giving a = 2 x 3 = 6.
const summaryFit = () =>
  fitPolynomial(
    [0, 1, 2, 3, 4, 5].map((x) => ({ x, y: 1 + 2 * x + 3 * x * x, sigma: 0.01 })),
    2,
  );

const summaryInput = (overrides: Partial<FitSummaryInput> = {}): FitSummaryInput => ({
  result: summaryFit(),
  model: 'quadratic',
  xQuantity: 'time',
  yQuantity: 'x',
  seriesLabel: 'Object A',
  ...overrides,
});

// A quadratic against time reads back as motion, and the acceleration shown is
// twice the leading coefficient — the same doubling the panel promises.
{
  const groups = fitSummaryGroups(summaryInput());
  const labels = groups.map((group) => group.label);
  assert.ok(labels.some((label) => label.includes('Object A')));
  assert.ok(labels.includes('Read as motion'));
  assert.ok(labels.includes('Goodness of fit'));

  const motion = groups.find((group) => group.label === 'Read as motion')!;
  const acceleration = motion.values.find((value) => value.label === 'a = 2A')!;
  assert.equal(acceleration.unit, 'm/s²');
  assert.ok(acceleration.value.startsWith('6'), `expected a near 6, got ${acceleration.value}`);
  assert.equal(fitSummaryProblem(summaryInput()), null);
}

// Plotting something that is not a position against time still fits, but must
// not be dressed up as kinematics.
{
  const groups = fitSummaryGroups(summaryInput({ yQuantity: 'speed' }));
  assert.ok(!groups.some((group) => group.label === 'Read as motion'));
}

// A line through velocity against time is the other honest route to `a`.
{
  const linear = fitPolynomial(
    [0, 1, 2, 3].map((x) => ({ x, y: 4 + 1.5 * x, sigma: 0.01 })),
    1,
  );
  const groups = fitSummaryGroups(
    summaryInput({ result: linear, model: 'linear', yQuantity: 'vx' }),
  );
  const motion = groups.find((group) => group.label === 'Read as motion')!;
  assert.ok(motion.values.some((value) => value.label === 'a = slope' && value.unit === 'm/s²'));
}

// Nothing selected is not an error, and a failed fit is reported as one.
{
  assert.ok(fitSummaryProblem(summaryInput({ model: 'none', result: null }))?.length);
  assert.deepEqual(fitSummaryGroups(summaryInput({ model: 'none', result: null })), []);
  const tooFew = fitPolynomial([{ x: 0, y: 0 }], 2);
  const problem = fitSummaryProblem(summaryInput({ result: tooFew }));
  assert.ok(problem !== null && problem.includes('at least 3'));
  assert.equal(fitSummaryNote(tooFew), null);
}

// One line per group, each naming its values — the form the caption uses.
{
  const lines = fitSummaryLines(fitSummaryGroups(summaryInput()));
  assert.equal(lines.length, 3);
  assert.ok(lines[0].includes('A (t² term) ='));
  assert.ok(lines.some((line) => line.includes('a = 2A =') && line.includes('m/s²')));
}

const exportMeta = (overrides: Partial<PlotExportMeta> = {}): PlotExportMeta => ({
  clipName: 'caltrain-tutorial.mp4',
  xLabel: 'time (s)',
  yLabel: 'x (m)',
  seriesLabels: ['x'],
  pointCount: 10,
  fps: 30,
  metersPerPixel: 0.00966,
  fitRange: null,
  fitRangeIsSubset: false,
  ...overrides,
});

// A saved plot has to stand on its own in a lab report, so its caption carries
// the scale and the frame rate: without those the axes cannot be checked.
{
  const lines = buildCaptionLines(exportMeta(), summaryInput());
  const joined = lines.join(' | ');
  assert.ok(lines[0].includes('x (m) against time (s)'));
  assert.ok(joined.includes('10 points'));
  assert.ok(joined.includes('30.00 fps'));
  assert.ok(joined.includes('m/px'));
  // The caption repeats exactly what the panel says, rather than recomputing it.
  fitSummaryLines(fitSummaryGroups(summaryInput())).forEach((line) => {
    assert.ok(lines.includes(line), `caption is missing the panel line: ${line}`);
  });

  // The goodness-of-fit number belongs in a figure someone pastes into a report.
  // The paragraph coaching them about weighting does not — that stays on screen,
  // next to the controls it is talking about.
  assert.ok(joined.includes('χ² per d.o.f.'), 'caption should keep the chi-square value');
  const note = fitSummaryNote(summaryFit())!;
  assert.ok(note.includes('uncertainty slider'));
  lines.forEach((line) => {
    assert.ok(
      !note.includes(line),
      `caption should not carry the fit note, but has: ${line}`,
    );
  });
}

// Singular/plural, an unset scale, and no fit all have to read properly.
{
  const lines = buildCaptionLines(
    exportMeta({ pointCount: 1, metersPerPixel: null }),
    summaryInput({ model: 'none', result: null }),
  );
  const joined = lines.join(' | ');
  assert.ok(joined.includes('1 point') && !joined.includes('1 points'));
  assert.ok(!joined.includes('m/px'));
  assert.ok(joined.includes('No fit applied.'));
}

// A narrowed fit range is stated, because it changes what the numbers mean.
{
  const withRange = buildCaptionLines(
    exportMeta({ fitRange: { min: 0, max: 3 }, fitRangeIsSubset: true }),
    summaryInput(),
  );
  assert.ok(withRange.some((line) => line.startsWith('Fitted over time (s) from')));
  const wholeRange = buildCaptionLines(
    exportMeta({ fitRange: { min: 0, max: 5 } }),
    summaryInput(),
  );
  assert.ok(!wholeRange.some((line) => line.startsWith('Fitted over')));
}

// --- Video metadata arriving twice ---------------------------------------

// Regression: a student marking a short .mov had the clip start playing under
// them on about the tenth click. `loadedmetadata` and `durationchange` share a
// handler, and QuickTime containers commonly revise their duration once
// decoding reaches a part of the file the browser had not parsed — which a seek
// deep into a short clip is exactly what provokes. The handler ended by
// measuring the frame rate, and measuring a frame rate means playing the clip.
{
  // First word about a usable clip: adopt it and measure the frame rate.
  assert.equal(metadataAction(4.5, false), 'initialise');

  // The same news again, now that the clip is in use, must never re-probe.
  assert.equal(metadataAction(4.5, true), 'update');
  assert.equal(metadataAction(4.4, true), 'update');

  // No usable duration yet: provoke one by seeking past the end.
  assert.equal(metadataAction(Number.POSITIVE_INFINITY, false), 'await-duration');
  assert.equal(metadataAction(Number.NaN, false), 'await-duration');
  assert.equal(metadataAction(0, false), 'await-duration');

  // The same nonsense once the clip is running would seek a student to 1e9.
  assert.equal(metadataAction(Number.POSITIVE_INFINITY, true), 'ignore');
  assert.equal(metadataAction(Number.NaN, true), 'ignore');
  assert.equal(metadataAction(0, true), 'ignore');

  // Only the very first report may trigger a probe, however many arrive.
  const durations = [Number.POSITIVE_INFINITY, 4.5, 4.5, 4.51, Number.NaN, 4.51];
  let initialised = false;
  const probes = durations.filter((duration) => {
    const action = metadataAction(duration, initialised);
    if (action === 'initialise') initialised = true;
    return action === 'initialise';
  });
  assert.equal(probes.length, 1, 'the frame rate must be probed exactly once per clip');
}

console.log('Video analysis tests passed.');

// --- Motion Match: generated targets, scoring, and submission validation ---
{
  const {
    DROPOUT_DISTANCE,
    GRID_POINTS,
    MAX_TARGET_SPEED,
    MAX_TOTAL_SCORE,
    MOTION_GAME_DEFAULTS,
    MOTION_GRAPH_COUNT,
    MOTION_GRAPH_IDS,
    ROUND_SECONDS,
    SUBMISSION_PERIOD_SECONDS,
    SCORING_GAP_SECONDS,
    SCORING_ZERO_AT,
    TARGET_BAND,
    describeTarget,
    fromMotionSamples,
    generateMotionGraphs,
    impliedPosition,
    motionGameTotal,
    normalizeMotionGameScoreRow,
    randomSeed,
    scoreAttempt,
    selectBestMotionGameScoresByUniqueName,
    targetAt,
    targetSeries,
    toMotionSamples,
    validateMotionGameScoreSubmission,
  } = await import('../../src/lib/kinematics/motionGame.ts');

  // --- every generated target has to be walkable inside three metres -----
  //
  // The targets are random now, so this is the property that matters: not that
  // one hand-tuned curve fits the room, but that no seed can produce one that
  // does not. If the generator is ever loosened, this is the test that should
  // stop it. Three metres is where the detector stops being reliable.
  const REACH_MIN = 0.5;
  const REACH_MAX = 3.0;
  const WALKABLE_SPEED = 0.65;
  const SPAN_BUDGET = 2.5;
  const SEEDS = 400;

  let widestSpan = 0;
  let fastest = 0;

  for (let seed = 0; seed < SEEDS; seed += 1) {
    const graphs = generateMotionGraphs(seed);

    assert.equal(graphs.length, MOTION_GRAPH_COUNT, `seed ${seed}: wrong graph count`);
    assert.deepEqual(
      graphs.map((g) => g.id),
      [...MOTION_GRAPH_IDS],
      `seed ${seed}: graphs out of order`,
    );
    assert.deepEqual(
      graphs.map((g) => g.quantity),
      ['position', 'position', 'velocity'],
      `seed ${seed}: two position graphs then a velocity graph`,
    );

    graphs.forEach((graph) => {
      const where = `seed ${seed} / ${graph.id}`;
      assert.equal(graph.durationSeconds, ROUND_SECONDS, `${where}: wrong duration`);
      assert.ok(graph.segments.length > 0, `${where}: no segments`);

      // Segment times must march forward and finish exactly on the round.
      let previousTime = 0;
      graph.segments.forEach((segment) => {
        assert.ok(
          segment.until > previousTime - 1e-9,
          `${where}: segment times go backwards at ${segment.until}`,
        );
        previousTime = segment.until;
      });
      assert.ok(
        Math.abs(graph.segments[graph.segments.length - 1].until - ROUND_SECONDS) < 1e-9,
        `${where}: last segment ends at ${previousTime}, not ${ROUND_SECONDS}`,
      );

      // A hold must restate the running value, or targetAt steps.
      let previousValue = graph.startValue;
      graph.segments.forEach((segment) => {
        if (segment.ease === 'hold') {
          assert.ok(
            Math.abs(segment.value - previousValue) < 1e-9,
            `${where}: hold at ${segment.value} after ${previousValue}`,
          );
        }
        previousValue = segment.value;
      });

      // targetAt is continuous.
      for (let t = 0; t < ROUND_SECONDS; t += 0.02) {
        const jump = Math.abs(targetAt(graph, t + 0.02) - targetAt(graph, t));
        assert.ok(jump < 0.05, `${where}: targetAt jumps ${jump.toFixed(3)} at t=${t.toFixed(2)}`);
      }

      // The walk the target implies stays in the room, at a walking pace.
      let minPosition = Infinity;
      let maxPosition = -Infinity;

      for (let t = 0; t <= ROUND_SECONDS; t += 0.05) {
        const position = impliedPosition(graph, t);
        minPosition = Math.min(minPosition, position);
        maxPosition = Math.max(maxPosition, position);

        const after = Math.min(t + 0.1, ROUND_SECONDS);
        const before = Math.max(t - 0.1, 0);
        const speed = Math.abs(
          (impliedPosition(graph, after) - impliedPosition(graph, before)) / (after - before),
        );
        fastest = Math.max(fastest, speed);
        assert.ok(
          speed <= WALKABLE_SPEED,
          `${where}: demands ${speed.toFixed(3)} m/s at t=${t.toFixed(2)}`,
        );
      }

      widestSpan = Math.max(widestSpan, maxPosition - minPosition);
      assert.ok(minPosition >= REACH_MIN, `${where}: comes within ${minPosition.toFixed(2)} m`);
      assert.ok(maxPosition <= REACH_MAX, `${where}: reaches ${maxPosition.toFixed(2)} m`);
      assert.ok(
        maxPosition - minPosition <= SPAN_BUDGET,
        `${where}: spans ${(maxPosition - minPosition).toFixed(2)} m, over the ${SPAN_BUDGET} m budget`,
      );

      // And it has to actually ask for a walk, not a stand.
      assert.ok(
        maxPosition - minPosition >= 0.5,
        `${where}: only spans ${(maxPosition - minPosition).toFixed(2)} m — nothing to walk`,
      );
    });
  }

  assert.ok(widestSpan <= SPAN_BUDGET, `widest generated span was ${widestSpan.toFixed(2)} m`);
  assert.ok(fastest <= MAX_TARGET_SPEED + 0.05, `fastest generated pace was ${fastest.toFixed(3)} m/s`);
  assert.ok(TARGET_BAND.min >= 0.5 && TARGET_BAND.max <= 3.0);
  // Harder than the original 2.3 m / 0.4 m/s targets, and it has to show: some
  // seed must actually use the far end and the faster pace.
  assert.ok(widestSpan > 1.9, `targets never go far; widest span ${widestSpan.toFixed(2)} m`);
  assert.ok(fastest > 0.45, `targets never go fast; fastest pace ${fastest.toFixed(3)} m/s`);

  // --- seeded, so the server can rebuild what the browser drew -----------
  assert.deepEqual(
    generateMotionGraphs(12345),
    generateMotionGraphs(12345),
    'the same seed must rebuild identical graphs',
  );
  assert.notDeepEqual(
    generateMotionGraphs(1),
    generateMotionGraphs(2),
    'different seeds should give different graphs',
  );

  // And they are genuinely varied, not three shapes on rotation.
  const shapes = new Set(
    Array.from({ length: 120 }, (_, seed) => JSON.stringify(generateMotionGraphs(seed))),
  );
  assert.ok(shapes.size >= 115, `only ${shapes.size} distinct target sets from 120 seeds`);

  assert.ok(randomSeed(() => 0) >= 0);
  assert.ok(randomSeed(() => 0.999999) <= 0xffffffff);

  const [linear, curved, velocityGraph] = generateMotionGraphs(2024);
  assert.equal(targetSeries(linear).length, GRID_POINTS);
  assert.equal(GRID_POINTS, 141, '14 s at 10 Hz, inclusive of both ends');
  assert.equal(targetAt(linear, 100), linear.segments[linear.segments.length - 1].value);
  assert.match(describeTarget(velocityGraph), /Velocity target:/);
  assert.match(describeTarget(linear), /Distance from the detector target:/);

  // --- scoring whole attempts --------------------------------------------
  const traceFor = (graph: TargetGraph, offset = 0, noise = 0): MotionSample[] => {
    let state = 12345;
    const random = () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648 - 0.5;
    };
    const count = Math.floor(graph.durationSeconds / SUBMISSION_PERIOD_SECONDS) + 1;
    return Array.from({ length: count }, (_, index) => {
      const t = index * SUBMISSION_PERIOD_SECONDS;
      return {
        t,
        distance: impliedPosition(graph, t) + offset + noise * random(),
        quality: 'ok',
      };
    });
  };

  // --- scoring reflects how far off you actually were ---------------------
  //
  // There is no band inside which a run is simply "correct": the score is
  // 100 x (1 - rms/zeroAt), so error always costs something. What is forgiven
  // is the sensor, not the walk — brief dropouts and jitter, never a bias or a
  // lag.

  // Walking the target exactly is the only way to a perfect score. The velocity
  // graphs land a point short because the measured velocity is a sliding fit
  // and the target is not, which is honest rather than worth chasing.
  for (const seed of [0, 7, 99, 2024, 314159]) {
    generateMotionGraphs(seed).forEach((graph) => {
      const perfect = scoreAttempt(graph, traceFor(graph));
      assert.ok(
        perfect >= 98 && perfect <= 100,
        `seed ${seed} / ${graph.id}: an exact walk should be near-perfect, got ${perfect}`,
      );
    });
  }

  // No free deadband: a few centimetres of steady bias costs real marks.
  const offsetScores = [0, 0.02, 0.05, 0.1, 0.2, 0.3].map((offset) =>
    scoreAttempt(linear, traceFor(linear, offset)),
  );
  assert.equal(offsetScores[0], 100);
  assert.ok(offsetScores[1] < 100, `a 2 cm bias must cost something, got ${offsetScores[1]}`);
  assert.ok(
    offsetScores[2] <= 92,
    `a 5 cm bias should be clearly short of perfect, got ${offsetScores[2]}`,
  );
  for (let index = 1; index < offsetScores.length; index += 1) {
    assert.ok(
      offsetScores[index] < offsetScores[index - 1],
      `score must fall as bias grows: ${offsetScores.join(', ')}`,
    );
  }

  // Being off by more than the whole tolerance scores nothing, and nothing
  // ever scores above 100.
  generateMotionGraphs(2024).forEach((graph) => {
    if (graph.quantity !== 'position') return;
    assert.equal(scoreAttempt(graph, traceFor(graph, 1.5)), 0, `${graph.id}: 1.5 m off scores 0`);
  });
  for (let seed = 0; seed < 40; seed += 1) {
    generateMotionGraphs(seed).forEach((graph) => {
      [0, 0.05, 0.3, 2].forEach((offset) => {
        const score = scoreAttempt(graph, traceFor(graph, offset));
        assert.ok(
          score >= 0 && score <= 100,
          `seed ${seed} / ${graph.id} @ ${offset}: score ${score} out of range`,
        );
      });
    });
  }

  // Lag is the error mode a real walker actually has, and it is penalised.
  const lagged = (graph: TargetGraph, lag: number): MotionSample[] => {
    const count = Math.floor(graph.durationSeconds / SUBMISSION_PERIOD_SECONDS) + 1;
    return Array.from({ length: count }, (_, index) => {
      const t = index * SUBMISSION_PERIOD_SECONDS;
      return { t, distance: impliedPosition(graph, Math.max(0, t - lag)), quality: 'ok' };
    });
  };
  assert.ok(
    scoreAttempt(linear, lagged(linear, 0.2)) < 98,
    'a fifth of a second behind the target should cost marks',
  );
  assert.ok(
    scoreAttempt(linear, lagged(linear, 0.5)) < scoreAttempt(linear, lagged(linear, 0.2)),
    'falling further behind costs more',
  );

  // --- but the sensor is forgiven ----------------------------------------
  const withGap = (graph: TargetGraph, seconds: number, startIndex = 50): MotionSample[] => {
    const trace = traceFor(graph);
    const count = Math.round(seconds / SUBMISSION_PERIOD_SECONDS);
    for (let index = startIndex; index < startIndex + count && index < trace.length; index += 1) {
      trace[index] = { ...trace[index], distance: 0, quality: 'dropout' };
    }
    return trace;
  };

  // A brief disconnect on an otherwise perfect walk must not cost anything.
  [0.2, 0.3, 0.5].forEach((seconds) => {
    assert.equal(
      scoreAttempt(linear, withGap(linear, seconds)),
      100,
      `a ${seconds}s dropout must not be scored against the player`,
    );
  });

  // Sustained loss of signal is a different thing: there is no measurement.
  assert.ok(
    scoreAttempt(linear, withGap(linear, 4)) < 70,
    'four seconds of lost signal is genuinely missing data',
  );
  assert.ok(SCORING_GAP_SECONDS >= 0.5 && SCORING_GAP_SECONDS <= 2);

  // Alternating dropouts are bridged rather than punished.
  const speckled: MotionSample[] = traceFor(linear).map((sample, index) =>
    index % 2 === 0 ? sample : { ...sample, distance: 0, quality: 'dropout' },
  );
  assert.ok(
    scoreAttempt(linear, speckled) >= 98,
    `speckled dropouts should be bridged, got ${scoreAttempt(linear, speckled)}`,
  );

  // Jitter around the target averages out; a bias of the same size does not.
  assert.ok(
    scoreAttempt(linear, traceFor(linear, 0, 0.1)) > scoreAttempt(linear, traceFor(linear, 0.05)),
    'random wobble should cost less than a steady offset half its size',
  );

  // A short recording loses the marks it never earned.
  assert.ok(
    scoreAttempt(linear, traceFor(linear).slice(0, 10)) < 15,
    'scoring runs on the full grid, not on whatever was submitted',
  );
  assert.equal(scoreAttempt(linear, []), 0);

  // Doing nothing must not be worth much. This is the calibration that matters
  // most on the velocity round: velocities are small numbers, so scoring them
  // against a loose scale quietly handed most of the marks to anyone who simply
  // stood on the mark and waited.
  for (const seed of [0, 5, 41, 2024]) {
    generateMotionGraphs(seed).forEach((graph) => {
      const count = Math.floor(graph.durationSeconds / SUBMISSION_PERIOD_SECONDS) + 1;
      const stillTrace: MotionSample[] = Array.from({ length: count }, (_, index) => ({
        t: index * SUBMISSION_PERIOD_SECONDS,
        distance: graph.startMeters,
        quality: 'ok',
      }));
      const still = scoreAttempt(graph, stillTrace);
      assert.ok(
        still < 50,
        `seed ${seed} / ${graph.id}: standing still scored ${still}, which is too generous`,
      );
      assert.ok(
        still < scoreAttempt(graph, traceFor(graph)),
        `seed ${seed} / ${graph.id}: standing still must not beat walking it`,
      );
    });
  }

  assert.ok(SCORING_ZERO_AT.position > 0 && SCORING_ZERO_AT.velocity > 0);
  assert.ok(
    SCORING_ZERO_AT.velocity < SCORING_ZERO_AT.position,
    'velocity is scored on a tighter scale than position',
  );

  assert.equal(motionGameTotal([100, 100, 100]), MAX_TOTAL_SCORE);
  assert.equal(MAX_TOTAL_SCORE, 300);

  // --- submission validation ---------------------------------------------
  const RUN_SEED = 4242;

  const quantise = (samples: readonly MotionSample[]): MotionSample[] =>
    samples.map((sample) => ({
      ...sample,
      distance: Math.round(sample.distance * 1000) / 1000,
    }));

  const buildSubmission = (overrides = {}, seed = RUN_SEED) => {
    const graphs = generateMotionGraphs(seed);
    const attempts = graphs.map((graph) => ({
      graph: graph.id,
      retried: false,
      samples: fromMotionSamples(quantise(traceFor(graph, 0, 0.004))),
    }));
    const score = motionGameTotal(
      graphs.map((graph, index) => scoreAttempt(graph, toMotionSamples(attempts[index].samples))),
    );
    return { name: 'Ada', score, retriesUsed: 0, attempts, ...overrides };
  };

  const good = validateMotionGameScoreSubmission(buildSubmission(), RUN_SEED);
  assert.equal(good.ok, true, `a real-looking run must validate: ${good.errors.join('; ')}`);
  assert.equal(good.score, good.graphScores.reduce((a, b) => a + b, 0));
  assert.equal(good.name, 'Ada');
  assert.equal(good.graphScores.length, 3);
  assert.ok(good.score >= 295, `a clean walk should score near 300, got ${good.score}`);

  // The seed is the anti-cheat hinge: a run walked against one set of targets
  // must not validate against the set the server actually minted.
  for (const otherSeed of [1, 2, 3, 99, 12345]) {
    const mismatched = validateMotionGameScoreSubmission(buildSubmission({}, otherSeed), RUN_SEED);
    assert.equal(
      mismatched.ok,
      false,
      `a run walked against seed ${otherSeed} must not pass as seed ${RUN_SEED}`,
    );
  }

  // The submitted score is compared, never trusted.
  assert.equal(
    validateMotionGameScoreSubmission(buildSubmission({ score: good.score - 1 }), RUN_SEED).ok,
    false,
    'a mismatched score must be rejected',
  );
  assert.equal(
    validateMotionGameScoreSubmission(buildSubmission({ score: 9999 }), RUN_SEED).ok,
    false,
    'a score past the maximum is rejected',
  );
  assert.equal(
    validateMotionGameScoreSubmission(buildSubmission({ score: 12.5 }), RUN_SEED).ok,
    false,
  );

  // Structure.
  assert.equal(
    validateMotionGameScoreSubmission(buildSubmission({ attempts: [] }), RUN_SEED).ok,
    false,
  );
  assert.equal(
    validateMotionGameScoreSubmission(
      buildSubmission({ attempts: buildSubmission().attempts.slice(0, 2) }),
      RUN_SEED,
    ).ok,
    false,
  );
  {
    const swapped = buildSubmission();
    swapped.attempts = [swapped.attempts[1], swapped.attempts[0], swapped.attempts[2]];
    const result = validateMotionGameScoreSubmission(swapped, RUN_SEED);
    assert.equal(result.ok, false, 'attempts must be in graph order');
    assert.ok(result.errors.some((error) => /wrong graph/.test(error)));
  }
  {
    const short = buildSubmission();
    short.attempts[0].samples = short.attempts[0].samples.slice(0, 50);
    const result = validateMotionGameScoreSubmission(short, RUN_SEED);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((error) => /exactly 141 samples/.test(error)));
  }
  {
    const offGrid = buildSubmission();
    offGrid.attempts[0].samples = offGrid.attempts[0].samples.map(([t, d]) => [t + 3, d]);
    assert.equal(
      validateMotionGameScoreSubmission(offGrid, RUN_SEED).ok,
      false,
      'timestamps must sit on the grid',
    );
  }
  {
    const outOfRange = buildSubmission();
    outOfRange.attempts[0].samples[40] = [4.0, 12];
    assert.equal(
      validateMotionGameScoreSubmission(outOfRange, RUN_SEED).ok,
      false,
      '12 m is past the detector',
    );
  }
  {
    const teleport = buildSubmission();
    teleport.attempts[0].samples[40] = [4.0, 0.2];
    teleport.attempts[0].samples[41] = [4.1, 2.4];
    const result = validateMotionGameScoreSubmission(teleport, RUN_SEED);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((error) => /faster than a person can walk/.test(error)));
  }
  {
    // A synthesised trace that respects the physical bounds and the right seed
    // DOES validate. Asserted rather than left implicit: the board is protected
    // by the single-use run token, the server-minted seed, and recomputing the
    // score — not by detecting fabrication. See the note in motionGame.ts about
    // why the jitter check was dropped.
    const synthetic = buildSubmission();
    synthetic.attempts = generateMotionGraphs(RUN_SEED).map((graph) => ({
      graph: graph.id,
      retried: false,
      samples: fromMotionSamples(traceFor(graph)),
    }));
    synthetic.score = motionGameTotal(
      generateMotionGraphs(RUN_SEED).map((graph, index) =>
        scoreAttempt(graph, toMotionSamples(synthetic.attempts[index].samples)),
      ),
    );
    assert.equal(validateMotionGameScoreSubmission(synthetic, RUN_SEED).ok, true);
  }
  {
    const empty = buildSubmission();
    empty.attempts[0].samples = empty.attempts[0].samples.map(([t]) => [t, DROPOUT_DISTANCE]);
    const result = validateMotionGameScoreSubmission(empty, RUN_SEED);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((error) => /too few usable readings/.test(error)));
  }

  // Retries.
  assert.equal(
    validateMotionGameScoreSubmission(buildSubmission({ retriesUsed: 3 }), RUN_SEED).ok,
    true,
  );
  assert.equal(
    validateMotionGameScoreSubmission(buildSubmission({ retriesUsed: 4 }), RUN_SEED).ok,
    false,
  );
  assert.equal(
    validateMotionGameScoreSubmission(buildSubmission({ retriesUsed: -1 }), RUN_SEED).ok,
    false,
  );
  assert.equal(MOTION_GAME_DEFAULTS.maxRetries, 3, 'one retry per graph');

  // Names are masked on the way in and rejected outright.
  const blocked = validateMotionGameScoreSubmission(buildSubmission({ name: 'n1gger' }), RUN_SEED);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.name, 'Player');


  // --- row normalisation and ranking -------------------------------------
  const row = normalizeMotionGameScoreRow({
    id: 7,
    name: '  Ada  ',
    score: 271,
    graph1_score: 95,
    graph2_score: 88,
    graph3_score: 88,
    retries_used: 1,
    created_at: 1234,
  });
  assert.equal(row.id, '7');
  assert.equal(row.name, 'Ada');
  assert.equal(row.graph2Score, 88);
  assert.equal(row.retriesUsed, 1);

  const base = { graph1Score: 0, graph2Score: 0, graph3Score: 0 };
  const ranked = selectBestMotionGameScoresByUniqueName([
    { name: 'Ada', score: 250, ...base, retriesUsed: 0, createdAt: 3 },
    { name: 'ada', score: 280, ...base, retriesUsed: 2, createdAt: 4 },
    { name: 'Bo', score: 280, ...base, retriesUsed: 0, createdAt: 5 },
  ]);
  assert.equal(ranked.length, 2, 'one row per player');
  assert.equal(ranked[0].name, 'Bo', 'a tie breaks toward fewer retries');
  assert.equal(ranked[1].score, 280, 'and each player keeps their best run');
}

// --- Motion Match: what Practice changes, and what must never change -------
{
  const { MOTION_GRAPH_COUNT, generateMotionGraphs } = await import(
    '../../src/lib/kinematics/motionGame.ts'
  );
  const {
    canRetryRound,
    matchOutcome,
    mergeAttempt,
    nextRoundAction,
    pickPracticeGraphIndex,
    playerResults,
    practiceGraph,
    turnAt,
    turnCount,
    turnIndexFor,
  } = await import('../../src/lib/kinematics/motionSession.ts');

  // --- the browser/endpoint contract ---------------------------------------
  //
  // The scoring endpoint rebuilds the targets from the seed alone, so the
  // generator's output is a wire format in everything but name. The property
  // tests above assert that generated targets are *walkable*; this asserts they
  // are the *same*, which is what a submission's rescoring depends on. Practice
  // takes one graph out of this triple rather than calling a generator of its
  // own precisely so this stays true.
  const GOLDEN: Array<[number, Array<[string, number, number, number]>]> = [
    [0, [['position-linear', 0.91, 0.91, 5], ['position-curved', 0.69, 0.69, 3], ['velocity-steps', 0, 0.85, 13]]],
    [1, [['position-linear', 0.81, 0.81, 7], ['position-curved', 0.65, 0.65, 3], ['velocity-steps', 0, 0.91, 9]]],
    [7, [['position-linear', 0.83, 0.83, 5], ['position-curved', 0.69, 0.69, 3], ['velocity-steps', 0, 0.81, 9]]],
    [12345, [['position-linear', 1.1, 1.1, 7], ['position-curved', 0.94, 0.94, 3], ['velocity-steps', 0, 0.86, 13]]],
  ];

  for (const [seed, expected] of GOLDEN) {
    const built = generateMotionGraphs(seed);
    assert.equal(built.length, expected.length);
    built.forEach((graph, index) => {
      const [id, startValue, startMeters, segments] = expected[index];
      assert.equal(graph.id, id, `seed ${seed} graph ${index} id`);
      assert.ok(Math.abs(graph.startValue - startValue) < 1e-9, `seed ${seed} graph ${index} startValue`);
      assert.ok(Math.abs(graph.startMeters - startMeters) < 1e-9, `seed ${seed} graph ${index} startMeters`);
      assert.equal(graph.segments.length, segments, `seed ${seed} graph ${index} segment count`);
    });
  }

  // --- which graph a practice round walks ----------------------------------
  const SEEDS = 400;
  const seen = new Set<number>();
  for (let seed = 0; seed < SEEDS; seed += 1) {
    const position = pickPracticeGraphIndex('position', seed);
    assert.ok(position === 0 || position === 1, `position practice never rolls the velocity graph (seed ${seed})`);
    assert.equal(pickPracticeGraphIndex('velocity', seed), 2);

    const mixed = pickPracticeGraphIndex('mixed', seed);
    assert.ok(mixed >= 0 && mixed < MOTION_GRAPH_COUNT);
    seen.add(mixed);
  }
  assert.equal(seen.size, MOTION_GRAPH_COUNT, 'mixed practice reaches every generator');

  for (let seed = 0; seed < 50; seed += 1) {
    assert.equal(practiceGraph('position', seed).quantity, 'position');
    assert.equal(practiceGraph('velocity', seed).quantity, 'velocity');
    assert.equal(
      practiceGraph('mixed', seed).id,
      practiceGraph('mixed', seed).id,
      'the same request and seed produce the same graph',
    );
  }

  // --- what an attempt does to the round it lands in ------------------------
  const attemptOf = (score: number) => ({ samples: [], score });

  {
    // A match keeps the better walk and spends the retry either way.
    const first = mergeAttempt(null, attemptOf(70), 'match');
    assert.equal(first.score, 70);
    assert.equal(first.retried, false);

    const worse = mergeAttempt(first, attemptOf(40), 'match');
    assert.equal(worse.score, 70, 'the better attempt survives');
    assert.equal(worse.retried, true, 'and the retry is spent');

    const better = mergeAttempt(first, attemptOf(90), 'match');
    assert.equal(better.score, 90);
    assert.equal(better.retried, true);

    assert.equal(canRetryRound(first, 'match'), true);
    assert.equal(canRetryRound(worse, 'match'), false, 'one retry per graph');
  }

  {
    // Practice shows the walk you just did and never runs out of retries.
    const first = mergeAttempt(null, attemptOf(70), 'practice');
    const second = mergeAttempt(first, attemptOf(40), 'practice');
    assert.equal(second.score, 40, 'the latest attempt is the one on screen');
    assert.equal(second.retried, false);
    assert.equal(canRetryRound(second, 'practice'), true);
  }

  // --- what the button under a reviewed round does --------------------------
  assert.equal(nextRoundAction('match', 0, 3), 'advance');
  assert.equal(nextRoundAction('match', 1, 3), 'advance');
  assert.equal(nextRoundAction('match', 2, 3), 'finish');
  assert.equal(nextRoundAction('practice', 0, 1), 'reroll');

  // --- two players, one detector -------------------------------------------
  assert.equal(turnCount('match', 3, 1), 3);
  assert.equal(turnCount('match', 3, 2), 6);
  assert.equal(turnCount('practice', 3, 2), 1, 'practice is always one walk');

  // One player is the old order exactly.
  assert.deepEqual(
    [0, 1, 2].map((turn) => turnAt(turn, 1)),
    [0, 1, 2].map((graphIndex) => ({ graphIndex, player: 0 })),
  );

  // Two players both walk a graph before the next one, and who goes first
  // swaps each graph so walking second is not always the same person's edge.
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((turn) => turnAt(turn, 2)),
    [
      { graphIndex: 0, player: 0 },
      { graphIndex: 0, player: 1 },
      { graphIndex: 1, player: 1 },
      { graphIndex: 1, player: 0 },
      { graphIndex: 2, player: 0 },
      { graphIndex: 2, player: 1 },
    ],
  );
  for (const players of [1, 2] as const) {
    for (let turn = 0; turn < turnCount('match', 3, players); turn += 1) {
      const { graphIndex, player } = turnAt(turn, players);
      assert.equal(turnIndexFor(graphIndex, player, players), turn, 'turnIndexFor inverts turnAt');
    }
  }
  assert.equal(nextRoundAction('match', 4, 6), 'advance');
  assert.equal(nextRoundAction('match', 5, 6), 'finish', 'a two-player match ends after six walks');

  // Each player's results come back in graph order whatever order they walked.
  const perTurn = ['p1g1', 'p2g1', 'p2g2', 'p1g2', 'p1g3', 'p2g3'];
  assert.deepEqual(playerResults(perTurn, 0, 2, 3), ['p1g1', 'p1g2', 'p1g3']);
  assert.deepEqual(playerResults(perTurn, 1, 2, 3), ['p2g1', 'p2g2', 'p2g3']);
  assert.deepEqual(playerResults(['a', 'b', 'c'], 0, 1, 3), ['a', 'b', 'c']);
  assert.deepEqual(playerResults(['p1g1'], 1, 2, 3), [null, null, null], 'unwalked turns are null');

  assert.deepEqual(matchOutcome([240, 210]), { kind: 'win', winner: 0 });
  assert.deepEqual(matchOutcome([180, 255]), { kind: 'win', winner: 1 });
  assert.deepEqual(matchOutcome([230, 230]), { kind: 'tie' });
}

console.log('Motion Match tests passed.');

{
  const answer = catPathAnswer();
  assert.deepEqual(answer, [
    { x: 4, y: 0.5 },
    { x: 8, y: 2 },
    { x: 12, y: 4.5 },
    { x: 16, y: 8 },
    { x: 20, y: 12 },
    { x: 24, y: 16 },
  ]);
  for (let i = 4; i < answer.length; i += 1) {
    assert.equal(answer[i].y - answer[i - 1].y, 4, 'northward velocity holds at 4 m/s after t = 4 s');
  }

  assert.deepEqual(snapToGrid(4.3, 4.2, 0.5, 26, 18), { x: 4.5, y: 4 });
  assert.deepEqual(snapToGrid(-2, 30, 0.5, 26, 18), { x: 0, y: 18 }, 'snapping clamps to the grid');
  assert.deepEqual(snapToGrid(7.6, 1.4, 1, 26, 18), { x: 8, y: 1 });

  const all = gradeDots([...answer].reverse(), answer);
  assert.equal(all.correct, true, 'grading ignores placement order');
  assert.equal(gradeSummary(all, 6), 'All 6 dots are in the right place.');

  const partial = gradeDots([answer[0], answer[1], { x: 5, y: 5 }], answer);
  assert.equal(partial.correct, false);
  assert.equal(partial.matched.length, 2);
  assert.equal(partial.missing.length, 4);
  assert.deepEqual(partial.extra, [{ x: 5, y: 5 }]);
  assert.equal(gradeSummary(partial, 6), '2 of 6 dots correct, 1 extra dot.');

  const duplicate = gradeDots([answer[0], answer[0]], answer);
  assert.equal(duplicate.matched.length, 1, 'one dot cannot claim an answer point twice');
  assert.equal(duplicate.extra.length, 1);

  const placed = toggleDot(toggleDot([], { x: 4, y: 0.5 }), { x: 8, y: 2 });
  assert.equal(placed.length, 2);
  assert.deepEqual(toggleDot(placed, { x: 4, y: 0.5 }), [{ x: 8, y: 2 }], 'toggling an existing dot removes it');
}

console.log('Grid dot problem tests passed.');

// --- rolling launch (photogate lab sketch) ----------------------------------

{
  const {
    GRAVITY,
    METERS_PER_UNIT,
    SCENE,
    blocksGate,
    releaseBall,
    startBall,
    stepBall,
  } = await import('../../src/lib/kinematics/rollingLaunch.ts');

  const r = SCENE.radius;
  const dt = 1 / 240;
  const close = (actual: number, expected: number, relative: number, label: string) =>
    assert.ok(
      Math.abs(actual - expected) <= Math.abs(expected) * relative,
      `${label}: ${actual} vs ${expected}`,
    );

  // Released from the top of the ramp, run the whole trip and record it.
  const start = startBall();
  assert.equal(start.mode, 'parked');
  let ball = releaseBall(start);
  assert.equal(ball.mode, 'ramp', 'a ball put on the ramp starts rolling');

  const modes: string[] = [];
  const gateOrder: string[] = [];
  let time = 0;
  let rampExit: { t: number; v: number; y: number } | null = null;
  let tableEnd: { v: number } | null = null;
  let launch: { x: number; y: number; vx: number; vy: number } | null = null;
  let landing: { x: number; vy: number } | null = null;
  let firstBounceVy: number | null = null;
  let previous = ball;

  for (let frame = 0; frame < 2400 && ball.mode !== 'gone' && ball.mode !== 'rest'; frame += 1) {
    ball = stepBall(ball, dt);
    time += dt;
    if (modes.at(-1) !== ball.mode) modes.push(ball.mode);
    SCENE.gates.forEach((gate) => {
      if (blocksGate(ball, gate.x) && gateOrder.at(-1) !== gate.label) gateOrder.push(gate.label);
    });
    if (previous.mode === 'ramp' && ball.mode === 'table') {
      rampExit = { t: time, v: ball.vx, y: previous.y };
    }
    if (previous.mode === 'table' && ball.mode === 'air') {
      tableEnd = { v: previous.vx };
      launch = { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy };
    }
    if (!landing && launch && ball.y >= SCENE.floor - r - 1e-9) {
      landing = { x: ball.x, vy: previous.vy };
      firstBounceVy = ball.vy;
    }
    previous = ball;
  }

  assert.deepEqual(modes.slice(0, 3), ['ramp', 'table', 'air'], `trip went ${modes.join(' → ')}`);
  assert.deepEqual(gateOrder, ['A', 'B'], 'the ball cuts Gate A, then Gate B');
  assert.ok(rampExit && tableEnd && launch && landing && firstBounceVy !== null);

  // Rolling without slipping: v² = (10/7) g Δh down the ramp.
  const drop = rampExit.y - start.y;
  close(rampExit.v, Math.sqrt((10 / 7) * GRAVITY * drop), 0.01, 'speed at the foot of the ramp');
  const sinTheta = (SCENE.rampBottom.y - SCENE.rampTop.y) /
    Math.hypot(SCENE.rampBottom.x - SCENE.rampTop.x, SCENE.rampBottom.y - SCENE.rampTop.y);
  const accel = (5 / 7) * GRAVITY * sinTheta;
  close(rampExit.t, rampExit.v / accel, 0.02, 'time down the ramp');

  // The table barely slows it, and it leaves the edge horizontally.
  assert.ok(tableEnd.v < rampExit.v && tableEnd.v > rampExit.v * 0.98, 'the table barely slows it');
  assert.ok(Math.abs(launch.vy) < 1e-6 * GRAVITY, 'launch is horizontal');

  // A plain projectile from there: x = v·√(2h/g).
  const fall = SCENE.floor - r - launch.y;
  close(landing.x - launch.x, launch.vx * Math.sqrt((2 * fall) / GRAVITY), 0.01, 'landing distance');
  close(landing.vy, Math.sqrt(2 * GRAVITY * fall), 0.01, 'impact speed');
  assert.ok(firstBounceVy < 0, 'it bounces');
  close(-firstBounceVy, 0.3 * landing.vy, 0.02, 'bounce keeps 30% of the normal speed');

  // At this scale, the whole trip lands a little over a metre out.
  const rangeMeters = (landing.x - SCENE.edge) * METERS_PER_UNIT;
  assert.ok(rangeMeters > 0.8 && rangeMeters < 1.3, `range ${rangeMeters} m`);

  // Placing the ball.
  const onRampFace = releaseBall({ x: 80, y: 110 });
  assert.equal(onRampFace.mode, 'ramp', 'inside the ramp snaps onto its face');
  const onTable = releaseBall({ x: 250, y: 125 });
  assert.equal(onTable.mode, 'rest', 'on the flat table it stays put');
  assert.equal(onTable.y, SCENE.tableTop - r);
  assert.equal(releaseBall({ x: 400, y: 300 }).mode, 'rest', 'below the floor lands on it');

  // Dropped a little above the table, it falls, settles, and stays.
  let dropped = releaseBall({ x: 250, y: SCENE.tableTop - r - 2 });
  assert.equal(dropped.mode, 'air');
  for (let frame = 0; frame < 240; frame += 1) dropped = stepBall(dropped, dt);
  assert.ok(dropped.mode === 'rest' || dropped.mode === 'table', `settled as ${dropped.mode}`);
  close(dropped.y, SCENE.tableTop - r, 1e-9, 'resting on the tabletop');

  // Dropped beside the table, it falls to the floor.
  let beside = releaseBall({ x: 450, y: 60 });
  for (let frame = 0; frame < 480; frame += 1) beside = stepBall(beside, dt);
  assert.equal(beside.y, SCENE.floor - r);
  assert.equal(beside.x, 450, 'a straight drop stays where it was dropped');

  // Nothing moves a parked or held ball.
  assert.deepEqual(stepBall(start, 1), start);
}

console.log('Rolling launch tests passed.');
