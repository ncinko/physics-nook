import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TOSS_DURATION,
  TOSS_ENERGY,
  TOSS_TIMES,
  describeKineticSketch,
  describeVelocitySketch,
  tossHeight,
  tossKinetic,
  tossPotential,
  tossVelocity,
} from '../../src/lib/kinematics/toss.ts';

test('the ball comes back to the hand as fast as it left, with its energy conserved', () => {
  assert.equal(TOSS_DURATION, 2);
  assert.ok(Math.abs(tossHeight(TOSS_DURATION)) < 1e-9);
  assert.ok(Math.abs(tossVelocity(TOSS_DURATION) + tossVelocity(0)) < 1e-9);
  for (let t = 0; t <= 2; t += 0.1) assert.ok(Math.abs(tossKinetic(t) + tossPotential(t) - TOSS_ENERGY) < 1e-9);
});

test('the numbers quoted in the feedback are the real ones', () => {
  assert.equal(Math.round(TOSS_ENERGY), 24);
  assert.equal(Math.round(tossPotential(0.5)), 18);
  assert.equal(Math.round(tossKinetic(0.5)), 6);
  assert.ok(Math.abs(tossVelocity(0) - tossVelocity(0.5) - 4.9) < 1e-9);
});

test('each way of misreading the velocity gets its own feedback', () => {
  const cases: [number[], RegExp][] = [
    [TOSS_TIMES.map(tossVelocity), /matches/],
    [[10, 5, 0, -5, -10], /matches/],
    [[-10, -5, 0, 5, 10], /upside down/],
    [[0, 0, 0, 0, 0], /already moving/],
    [[0, 5, 10, 5, 0], /already moving/],
    [[10, 5, 0, 5, 10], /sketched the speed/],
    [[10, 8, 6, -4, -10], /passes through zero/],
    [[10, 5, 0, 0, 0], /keeps speeding up/],
    [[10, 9, 0, -9, -10], /signs are right/],
  ];
  for (const [sketch, expected] of cases) assert.match(describeVelocitySketch(sketch), expected, sketch.join(' '));
});

test('each way of misreading the kinetic energy gets its own feedback', () => {
  const cases: [number[], RegExp][] = [
    [TOSS_TIMES.map(tossKinetic), /matches/],
    [TOSS_TIMES.map(tossPotential), /shape of the potential energy/],
    [[0, 0, 0, 0, 0], /at its fastest/],
    [[24, 24, 24, 24, 24], /leaves no kinetic energy/],
    [[24, 12, 0, 0, 0], /all 24 J is kinetic again/],
    [[24, 12, 0, 12, 24], /You drew 12 J/],
  ];
  for (const [sketch, expected] of cases) assert.match(describeKineticSketch(sketch), expected, sketch.join(' '));
});
