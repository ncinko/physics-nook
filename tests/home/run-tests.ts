import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  LIGHT,
  MAX_SPEED,
  chargeAt,
  fieldLinePoint,
  remember,
  stepCharge,
  type Sample,
} from '../../src/lib/home/chargeOnWire.ts';
import * as particle from '../../src/lib/home/freeParticle.ts';
import * as clock from '../../src/lib/home/lightClock.ts';
import * as string from '../../src/lib/home/pluckedString.ts';
import { TAU, eccentricityOf, orbitPeriod, orbitPoint } from '../../src/lib/home/orbit.ts';
import {
  ballOn,
  isAtRest,
  settleAboveBowl,
  standOn,
  stepBall,
  surfaceSlope,
  surfaceY,
  type BallState,
} from '../../src/lib/home/ballBowl.ts';
import { LINE_Y, STAGE_W } from '../../src/lib/home/stage.ts';
import { isWalking, standAt, stroll } from '../../src/lib/home/wander.ts';
import { MAX_CM, REST_CM, startPull, stepPull, wormEnd } from '../../src/lib/home/wormPull.ts';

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

test('bowl: a standing hedgehog is level at the bottom and leans with the slope', () => {
  assert.ok(Math.abs(standOn(MIDDLE, 13).tilt) < 1e-9);
  assert.ok(standOn(MIDDLE - 60, 13).tilt > 0.4, 'nose down on the way in from the left');
  for (let x = 40; x <= 280; x += 5) {
    const { y } = standOn(x, 13);
    assert.ok(y <= surfaceY(x) + 1e-9 && y > surfaceY(x) - 3, `feet near the line at ${x}`);
  }
});

test('strolling: an animal keeps to its range, moves at its speed, and both walks and stands', () => {
  const range = { from: 100, to: 180 };
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let animal = standAt(120);
  let walking = 0;
  let furthest = 0;
  for (let i = 0; i < 60 * 120; i += 1) {
    const next = stroll(animal, 1 / 60, range, 30, random);
    assert.ok(next.x >= range.from && next.x <= range.to);
    assert.ok(Math.abs(next.x - animal.x) <= 30 / 60 + 1e-9);
    if (next.x !== animal.x) assert.equal(next.facing, Math.sign(next.x - animal.x));
    if (isWalking(next)) walking += 1;
    furthest = Math.max(furthest, Math.abs(next.x - 120));
    animal = next;
  }
  assert.ok(walking > 60 * 20 && walking < 60 * 100, `walked for ${(walking / 60).toFixed(0)} of 120 s`);
  assert.ok(furthest > 30);
});

test('strolling: an animal left outside its range walks back into it', () => {
  let animal = standAt(20);
  for (let i = 0; i < 60 * 10; i += 1) animal = stroll(animal, 1 / 60, { from: 100, to: 180 }, 30, () => 0.5);
  assert.ok(animal.x >= 100);
});

test('worm: the chicken fetches the end of the worm, holds it, then lets it spring back', () => {
  const beak = 18;
  const range = { from: 190, to: 290 };
  let state = startPull(260);
  const go = (seconds: number, want: number | null) => {
    for (let t = 0; t < seconds; t += 1 / 60) state = stepPull(state, 1 / 60, { want, beak, range, random: () => 0.5 });
  };
  go(1, 7);
  assert.ok(state.holding);
  assert.equal(state.length, 7);
  assert.ok(Math.abs(state.chicken.x - beak - wormEnd(7)) < 1e-9, 'its beak is at the end of the worm');
  assert.equal(state.chicken.facing, -1);
  go(0.3, null);
  assert.equal(state.length, 7, 'it holds on for a moment');
  go(4, null);
  assert.equal(state.length, REST_CM);
  assert.ok(!state.holding);
  go(4, null);
  assert.ok(state.chicken.x >= range.from && state.chicken.x <= range.to);
  assert.ok(wormEnd(MAX_CM) + beak < STAGE_W);
});

test('string: a pluck splits into two half-height pulses that travel at the wave speed', () => {
  const pluck = { at: 160, pull: -40, age: 0.4 };
  const reach = string.WAVE_SPEED * 0.4;
  const left = string.displacement(pluck, 160 - reach);
  const right = string.displacement(pluck, 160 + reach);
  assert.ok(Math.abs(left - right) < 1e-9);
  const fade = Math.exp(-0.4 / 2.4);
  assert.ok(Math.abs(right / (-40 * fade) - 0.5) < 1e-9);
  assert.ok(Math.abs(string.displacement(pluck, 160)) < 1e-9, 'nothing left in the middle');
});

test('string: the ends stay fixed, a pulse comes back upside down, and the energy never grows', () => {
  const at = 200;
  const crossing = (string.TO - at + string.TO - at) / string.WAVE_SPEED;
  const back = string.displacement({ at, pull: -40, age: crossing }, at);
  assert.ok(back > 5, 'the right-hand pulse returns to where it started, on the other side');
  let last = Infinity;
  for (let age = 0; age < 12; age += 0.05) {
    const pluck = { at, pull: -40, age };
    let energy = 0;
    const h = 1e-3;
    for (let x = string.FROM + 0.5; x < string.TO; x += 1) {
      const slope = string.displacement(pluck, x + 0.01) - string.displacement(pluck, x - 0.01);
      const rate =
        string.displacement({ ...pluck, age: age + h }, x) -
        (age < h ? string.displacement({ ...pluck, age: 0 }, x) : string.displacement({ ...pluck, age: age - h }, x));
      energy += (slope / 0.02) ** 2 + (rate / ((age < h ? 1 : 2) * h) / string.WAVE_SPEED) ** 2;
    }
    assert.ok(energy <= last * 1.02, `energy grew at ${age.toFixed(2)} s`);
    last = energy;
    for (const end of [string.FROM, string.TO]) assert.equal(string.displacement(pluck, end), 0);
  }
  assert.ok(string.isStill({ at, pull: -40, age: 13 }));
});

/** A recorded shake of the charge, and the exact motion it was sampled from. */
const SHAKE = { size: 14, rate: 5 };
const shake = (t: number) => ({
  x: 160 + SHAKE.size * Math.sin(SHAKE.rate * t),
  v: SHAKE.size * SHAKE.rate * Math.cos(SHAKE.rate * t),
  a: -SHAKE.size * SHAKE.rate ** 2 * Math.sin(SHAKE.rate * t),
});

test('charge: at rest its field lines are straight and point away from it', () => {
  const history: Sample[] = [{ t: 0, x: 160, v: 0 }, { t: 2, x: 160, v: 0 }];
  for (const angle of [0.3, 1.7, 4]) {
    const p = fieldLinePoint(history, angle, 0.4);
    assert.ok(Math.abs(p.x - 160 - LIGHT * 0.4 * Math.cos(angle)) < 1e-9);
    assert.ok(Math.abs(p.y - LIGHT * 0.4 * Math.sin(angle)) < 1e-9);
  }
});

test('charge: a move is felt only where light has had time to bring the news', () => {
  const history: Sample[] = [{ t: 0, x: 100, v: 0 }, { t: 1, x: 100, v: 0 }, { t: 1.1, x: 109, v: 0 }, { t: 1.4, x: 109, v: 0 }];
  const near = fieldLinePoint(history, 1, 0.2);
  const far = fieldLinePoint(history, 1, 0.5);
  assert.ok(Math.abs(near.x - LIGHT * 0.2 * Math.cos(1) - 109) < 1e-9, 'close in, the line starts from where the charge is');
  assert.ok(Math.abs(far.x - LIGHT * 0.5 * Math.cos(1) - 100) < 1e-9, 'far out, from where it was');
});

test('charge: the lines follow the Liénard–Wiechert field of a shaken charge', () => {
  const history: Sample[] = [];
  for (let t = 0; t <= 3; t += 1 / 2000) history.push({ t, x: shake(t).x, v: shake(t).v });
  const now = history[history.length - 1]!.t;
  for (const angle of [0.4, 1.2, 1.9, 2.8]) {
    for (const ago of [0.1, 0.25, 0.4]) {
      const p = fieldLinePoint(history, angle, ago);
      const a = fieldLinePoint(history, angle, ago - 0.002);
      const b = fieldLinePoint(history, angle, ago + 0.002);
      const { x, v, a: acceleration } = shake(now - ago);
      const R = Math.hypot(p.x - x, p.y);
      assert.ok(Math.abs(R - LIGHT * ago) < 1e-3);
      const [nx, ny, beta, betaDot] = [(p.x - x) / R, p.y / R, v / LIGHT, acceleration / LIGHT];
      const k = (1 - nx * beta) ** 3;
      const near = (1 - beta * beta) / (k * R * R);
      const wave = 1 / (LIGHT * k * R);
      const ex = (nx - beta) * near + ((nx - beta) * nx * betaDot - betaDot * (1 - nx * beta)) * wave;
      const ey = ny * near + ny * nx * betaDot * wave;
      const [tx, ty] = [b.x - a.x, b.y - a.y];
      const sine = (tx * ey - ty * ex) / (Math.hypot(tx, ty) * Math.hypot(ex, ey));
      assert.ok(Math.abs(sine) < 0.01, `line and field differ by ${Math.asin(sine).toFixed(3)} rad`);
    }
  }
});

test('charge: it stays slower than light, comes to rest where it is put, and forgets old news', () => {
  let history: Sample[] = [{ t: 0, x: 80, v: 0 }];
  let top = 0;
  for (let i = 0; i < 300; i += 1) {
    history = remember(history, stepCharge(history[history.length - 1]!, 240, 1 / 60));
    top = Math.max(top, history[history.length - 1]!.v);
  }
  assert.ok(top <= MAX_SPEED && MAX_SPEED < LIGHT);
  const last = history[history.length - 1]!;
  assert.ok(Math.abs(last.x - 240) < 0.1 && Math.abs(last.v) < 0.1);
  assert.ok(history.length < 60);
  assert.ok(chargeAt(history, last.t - 0.55).t > history[0]!.t, 'the record still covers the whole picture');
});

test('light clock: light keeps one speed, and a moving clock ticks slower by gamma', () => {
  for (const half of [0, 20, 62, 140]) {
    const seconds = clock.pathLength(half) / clock.LIGHT;
    const dt = 1e-5;
    for (const ticks of [0.1, 0.35, 0.7, 1.2, 1.9]) {
      const a = clock.lightAt(ticks, half);
      const b = clock.lightAt(ticks + dt / seconds, half);
      assert.ok(Math.abs(Math.hypot(b.x - a.x, b.y - a.y) / dt - clock.LIGHT) < 1e-3);
      assert.ok(a.y >= 0 && a.y <= clock.HEIGHT && Math.abs(a.x) <= half + 1e-9);
    }
    const beta = clock.clockSpeed(half);
    assert.ok(beta < 1);
    assert.ok(Math.abs(clock.slowdown(half) - 1 / Math.sqrt(1 - beta * beta)) < 1e-9);
  }
});

test('particle: the chances always add up to one, and the wave spreads', () => {
  const sum = (state: particle.Measured) => {
    let total = 0;
    for (let x = particle.FROM; x <= particle.TO; x += 0.5) total += particle.chanceAt(state, x) * 0.5;
    return total;
  };
  for (const at of [40, 160, 260]) {
    for (const age of [0, 1, 3, particle.SPREAD_SECONDS]) {
      assert.ok(Math.abs(sum({ at, age }) - 1) < 0.01, `total ${sum({ at, age })} at ${age} s from ${at}`);
    }
  }
  assert.ok(particle.chanceAt({ at: 160, age: 5 }, 160) < particle.chanceAt({ at: 160, age: 0 }, 160) / 4);
});

test('particle: it can be found where the reader points, but not inside a wall', () => {
  assert.deepEqual(particle.foundAt(200), { at: 200, age: 0 });
  for (const x of [-50, 0, 320, 400]) {
    const { at } = particle.foundAt(x);
    assert.ok(at > particle.FROM && at < particle.TO);
  }
});

test('particle: a measurement finds one place, likelier where the wave is higher', () => {
  const state = { at: 160, age: 2 };
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const found = Array.from({ length: 400 }, () => particle.measure(state, random));
  assert.ok(found.every(({ at, age }) => age === 0 && at > particle.FROM && at < particle.TO));
  const mean = found.reduce((total, { at }) => total + at, 0) / found.length;
  const near = found.filter(({ at }) => Math.abs(at - 160) < 20).length;
  assert.ok(Math.abs(mean - 160) < 5);
  assert.ok(near > 200 && near < 390, `${near} of 400 were near the middle`);
});

test('home page: every picture belongs to a module', () => {
  const read = (path: string) => readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8');
  const table = read('components/home/HomeStation.tsx').match(/STATIONS[^{]*\{([^}]*)\}/)![1]!;
  const pictured = [...table.matchAll(/^\s*'?([a-z-]+)'?:/gm)].map((match) => match[1]!);
  const ids = `${read('data/modules/index.ts')}${read('data/modules/mechanicsPath.ts')}`;
  assert.equal(pictured.length, 8);
  for (const id of pictured) assert.ok(ids.includes(`id: '${id}'`), `no module is called ${id}`);
});
