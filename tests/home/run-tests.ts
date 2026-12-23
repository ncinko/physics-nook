import assert from 'node:assert/strict';
import test from 'node:test';

import { C, MAX_SPEED, pushSample, retardedField, stepCharge, type Sample } from '../../src/lib/home/retardedField.ts';
import { TAU, eccentricityOf, orbitPeriod, orbitPoint } from '../../src/lib/home/orbit.ts';
import {
  ballOn,
  isAtRest,
  settleAboveBowl,
  stepBall,
  surfaceSlope,
  surfaceY,
  type BallState,
} from '../../src/lib/home/ballBowl.ts';
import { LINE_Y, STAGE_W } from '../../src/lib/home/stage.ts';

test('orbit: perihelion and aphelion lie on the major axis', () => {
  const peri = orbitPoint(0, 0.5, 100, 160, 75);
  const aph = orbitPoint(Math.PI, 0.5, 100, 160, 75);
  assert.ok(Math.abs(peri.x - 260) < 1e-9 && Math.abs(peri.y - 75) < 1e-9);
  assert.ok(Math.abs(aph.x - 60) < 1e-9);
});

test('orbit: planet is closer to the Sun at perihelion than aphelion', () => {
  const sunX = 160 + 100 * 0.6;
  const peri = Math.abs(orbitPoint(0, 0.6, 100, 160, 75).x - sunX);
  const aph = Math.abs(orbitPoint(Math.PI, 0.6, 100, 160, 75).x - sunX);
  assert.ok(peri < aph);
});

test('orbit: pulling a circle longer raises the eccentricity from zero', () => {
  assert.equal(eccentricityOf(46, 46), 0);
  const a = 100;
  const e = eccentricityOf(a, 60);
  assert.ok(Math.abs(e - 0.8) < 1e-12);
  assert.ok(Math.abs(a * Math.sqrt(1 - e * e) - 60) < 1e-9);
});

test('orbit: the planet stays on a very stretched ellipse and sweeps equal areas in equal times', () => {
  const a = 124;
  const b = 46;
  const e = eccentricityOf(a, b);
  const at = (i: number) => orbitPoint((i / 20000) * TAU, e, a, 0, 0);
  for (let part = 0; part < 20; part += 1) {
    let area = 0;
    for (let i = part * 1000; i < (part + 1) * 1000; i += 1) {
      const { x, y } = at(i);
      assert.ok(Math.abs((x / a) ** 2 + (y / b) ** 2 - 1) < 1e-9);
      const next = at(i + 1);
      area += Math.abs((x - a * e) * next.y - (next.x - a * e) * y) / 2;
    }
    const expected = (Math.PI * a * b) / 20;
    assert.ok(Math.abs(area - expected) < 0.001 * expected, `area ${area} in part ${part}`);
  }
});

test('orbit: T² grows as a³', () => {
  assert.equal(orbitPeriod(46, 46, 3), 3);
  assert.ok(Math.abs(orbitPeriod(4 * 46, 46, 3) - 24) < 1e-9);
});

const MIDDLE = STAGE_W / 2;
// The curled hedgehog's radius on a computer, and on a phone, where a picture is smaller.
const RADII = [19, 31];

const run = (start: BallState, seconds: number, radius: number, onStep?: (b: BallState) => void) => {
  let b = start;
  for (let t = 0; t < seconds; t += 1 / 60) {
    b = stepBall(b, 1 / 60, radius);
    onStep?.(b);
  }
  return b;
};

test('bowl: the line is level where it meets the neighbouring pictures', () => {
  for (const x of [0, 10, STAGE_W - 10, STAGE_W]) {
    assert.equal(surfaceY(x), LINE_Y);
    assert.equal(surfaceSlope(x), 0);
  }
  assert.ok(surfaceY(MIDDLE) > LINE_Y + 40);
});

test('bowl: a dropped ball bounces lower than it fell, then rests at the bottom', () => {
  for (const radius of RADII) {
    const floor = surfaceY(MIDDLE) - radius;
    let highest = Infinity;
    const end = run({ x: MIDDLE, y: 40, vx: 0, vy: 0, angle: 0 }, 12, radius, (b) => {
      if (b.vy < 0) highest = Math.min(highest, b.y);
    });
    assert.ok(highest < floor - 3, 'ball bounces');
    assert.ok(highest > 40, 'rebounds lower than the drop height');
    assert.ok(isAtRest(end, radius));
    assert.ok(Math.abs(end.x - MIDDLE) < 2);
  }
});

test('bowl: a ball stays in the picture, above the line, and never gains energy', () => {
  for (const radius of RADII) {
    const energy = (b: BallState) => 0.5 * (b.vx * b.vx + b.vy * b.vy) + 420 * (200 - b.y);
    const start: BallState = { x: 60, y: 40, vx: 300, vy: -200, angle: 0 };
    const e0 = energy(start);
    run(start, 8, radius, (b) => {
      assert.ok(b.x >= 0 && b.x <= STAGE_W && b.y >= radius - 1e-6);
      assert.ok(b.y <= surfaceY(b.x) - radius + 1, 'not under the line');
      assert.ok(energy(b) <= e0 * 1.02, 'energy does not grow');
    });
  }
});

test('bowl: from anywhere it can be let go, the ball ends up at the bottom', () => {
  for (const radius of RADII) {
    for (let x = 0; x <= STAGE_W; x += 20) {
      let b = settleAboveBowl({ x, y: 999, vx: 0, vy: 0, angle: 0 }, radius);
      let t = 0;
      for (; t < 40 && !isAtRest(b, radius); t += 1 / 60) b = stepBall(b, 1 / 60, radius);
      assert.ok(t < 30, `settles from x = ${x} with radius ${radius}`);
      assert.ok(Math.abs(b.x - MIDDLE) < 3, `ends at ${b.x} from x = ${x}`);
    }
  }
});

test('bowl: released from the side, the ball swings through the bottom and back', () => {
  let b = ballOn(58, 19);
  let crossings = 0;
  for (let t = 0; t < 30 && !isAtRest(b, 19); t += 1 / 60) {
    const next = stepBall(b, 1 / 60, 19);
    if ((next.x - MIDDLE) * (b.x - MIDDLE) < 0) crossings += 1;
    b = next;
  }
  assert.ok(crossings >= 3, `crossed the bottom ${crossings} times`);
});

test('bowl: a ball standing still on a slope is not at rest', () => {
  assert.ok(!isAtRest(ballOn(70, 19), 19));
  assert.ok(isAtRest(ballOn(MIDDLE, 19), 19));
});

const rest = (x: number, y: number, t: number): Sample => ({ t, x, y, vx: 0, vy: 0, ax: 0, ay: 0 });

test('retarded field: a static charge gives the Coulomb field 1/R^2, pointing away', () => {
  const history = [rest(50, 75, 0), rest(50, 75, 5)];
  const { ex, ey } = retardedField(history, 5, 150, 75);
  assert.ok(Math.abs(ex - 1 / 100 ** 2) < 1e-9);
  assert.ok(Math.abs(ey) < 1e-12);
});

test('retarded field: a sudden move is felt only after the signal arrives', () => {
  // Charge sits at (50,75) until t=1, then at (50,25) afterwards (a quick hop).
  const history: Sample[] = [rest(50, 75, 0), rest(50, 75, 1), rest(50, 25, 1.001), rest(50, 25, 4)];
  const P = { x: 210, y: 75 }; // 160 px from the old position: signal takes ~1 s
  const early = retardedField(history, 1.5, P.x, P.y); // before arrival: still points away from the old spot
  assert.ok(Math.abs(early.ey) < 1e-4 && early.ex > 0);
  const late = retardedField(history, 3, P.x, P.y); // well after: points away from the new spot (which is above, so toward +y on screen)
  assert.ok(late.ey > 1e-5, 'now points away from the new position (positive y)');
});

test('charge body: speed is capped below the signal speed and it comes to rest when released', () => {
  const bounds = { minX: 0, maxX: 320, minY: 0, maxY: 150 };
  let body = { x: 20, y: 75, vx: 0, vy: 0 };
  let top = 0;
  for (let i = 0; i < 120; i += 1) {
    body = stepCharge(body, { x: 300, y: 75 }, 1 / 60, bounds).body;
    top = Math.max(top, Math.hypot(body.vx, body.vy));
  }
  assert.ok(top <= MAX_SPEED + 1e-6 && MAX_SPEED < C);
  for (let i = 0; i < 120; i += 1) body = stepCharge(body, null, 1 / 60, bounds).body;
  assert.ok(Math.hypot(body.vx, body.vy) < 1);
});

test('history keeps only what the retardation window needs', () => {
  const history: Sample[] = [rest(0, 0, 0)];
  for (let i = 1; i <= 600; i += 1) pushSample(history, rest(0, 0, i / 60));
  assert.ok(history.length < 200);
});
