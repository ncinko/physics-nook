import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  computeFit,
  fitProportional,
  sampleFit,
  derivative,
  fitSeries,
  integrate,
  seriesStats,
  smooth,
} from '../../src/lib/sensors/analysis.ts';
import { parseSensorRecord } from '../../src/lib/vernier/sensorRecord.ts';
import { FORCE_PLATE_RECORD, MAGNET_RECORD } from '../vernier/sensor-records.ts';
import { convertValue } from '../../src/lib/sensors/units.ts';
import { rateChoices, wantedPeriod } from '../../src/lib/sensors/rates.ts';
import { baseId, velocity, withDerived } from '../../src/lib/sensors/derived.ts';
import {
  DEFAULT_LAYOUT,
  dragDivider,
  parseLayout,
  plotHeight,
  withSensorsWidth,
} from '../../src/lib/sensors/layout.ts';
import { lineRuns, nextPlot, shownIds, toggled } from '../../src/lib/sensors/plots.ts';
import { findRoll, walkProblem, windowProblem, withoutJumps } from '../../src/lib/sensors/motionRuns.ts';
import { motion as motionLesson } from '../../src/lib/sheets/lessons/motion.ts';
import { GUIDE_NOTES, GuideRun, MOTION_GUIDE, NEW_GUIDE, NO_LAB, ROLL_ADVICE, WALK_ADVICE, WINDOW_ADVICE, isGuideLink, readGuide, writeGuide, type LabState } from '../../src/lib/sensors/guide.ts';
import { RUN_SECONDS, sampleRun } from '../../src/lib/sensors/sampleRuns.ts';
import { createMixedMerger } from '../../src/lib/sensors/mixedMerger.ts';
import { createAnalogDecoder } from '../../src/lib/sensors/analogDecoder.ts';
import { calibrateForce, readStoredGain } from '../../src/lib/sensors/forceCalibration.ts';
import { createRecorder, nextRunLabel, tareOffset } from '../../src/lib/sensors/recording.ts';
import { serializeSensorRuns } from '../../src/lib/sensors/export.ts';
import { sheetTable } from '../../src/lib/sensors/sheetTable.ts';
import { tableProblem, tableWorkbook } from '../../src/lib/sheets/handoff.ts';
import { cellKey, parseCellName } from '../../src/lib/sheets/address.ts';
import { parseWorkbook, serializeWorkbook } from '../../src/lib/sheets/workbook.ts';
import { cell } from '../../src/lib/sensors/delimited.ts';
import {
  BUMP_PEAK_N,
  BUMP_PERIOD_S,
  BUMP_WIDTH_S,
  CART,
  SCENE_NOISE_M,
  WALK,
  createSimulatedSource,
  scenePosition,
  simulatedSignal,
} from '../../src/lib/sensors/simulatedSource.ts';
import { boundsOf, clampWindow, withBound, zoomRange } from '../../src/lib/sensors/axis.ts';
import { nearestPoint, placeLabels } from '../../src/lib/sensors/hover.ts';
import { createRng } from '../../src/lib/shared/rng.ts';
import type { SensorChannel } from '../../src/lib/sensors/types.ts';
import { SENSOR_LABS, findLab, resolveLab } from '../../src/lib/sensors/labs.ts';
import {
  createDigitalDecoder,
  digitalChannels,
  hasPeriodicSensor,
} from '../../src/lib/sensors/digitalDecoder.ts';
import { NGIO_CHANNEL_ID, NGIO_EDGE_TICK_SECONDS } from '../../src/lib/vernier/ngioPackets.ts';
import { speedOfSound } from '../../src/lib/vernier/sensorIds.ts';

const near = (a: number, b: number, tol = 1e-9) =>
  assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

const force: SensorChannel = { id: 'ch1', name: 'Force', unit: 'N', quantity: 'Force' };

// --- stats / integral -------------------------------------------------------
{
  const t = [0, 1, 2, 3, 4];
  const y = [0, 2, 4, 2, 0];
  const stats = seriesStats(t, y)!;
  assert.equal(stats.max, 4);
  assert.equal(stats.tMax, 2);
  assert.equal(stats.min, 0);
  near(stats.mean, 1.6);
  near(integrate(t, y)!, 8); // triangle: base 4, height 4 -> 8
  near(integrate(t, y, { min: 0, max: 2 })!, 4);
  assert.equal(integrate([0], [1]), null);
  assert.equal(seriesStats([], []), null);
  // Non-finite samples are ignored, not propagated.
  near(seriesStats([0, 1, 2], [1, NaN, 3])!.mean, 2);
}

// --- derivative / smooth -------------------------------------------
{
  const t = [0, 1, 2, 3];
  const y = [0, 2, 4, 6];
  derivative(t, y).forEach((value) => near(value, 2));
  near(smooth([0, 3, 0], 3)[1], 1);

}

// --- fit --------------------------------------------------------------------
{
  const t = [0, 1, 2, 3, 4];
  const y = t.map((x) => 3 * x + 1);
  const result = fitSeries(t, y, 1);
  assert.ok(result.ok);
  if (result.ok) {
    near(result.fit.coefficients[1], 3, 1e-9);
    near(result.fit.coefficients[0], 1, 1e-9);
  }
  const windowed = fitSeries(t, y, 1, { min: 1, max: 3 });
  assert.ok(windowed.ok && windowed.fit.pointCount === 3);
}

// --- recorder ---------------------------------------------------------------
{
  const rec = createRecorder({ channels: [force] });
  [0, 0.1, 0.2].forEach((time, i) => rec.push({ t: 10 + time, channels: { ch1: i } }));
  const run = rec.finish('Run 1', 'a', 0);
  // Time is rebased to the first kept sample.
  near(run.t[0], 0);
  near(run.t[2], 0.2);
  assert.deepEqual(run.values[0], [0, 1, 2]);
}
{
  // Rising trigger with pre-trigger history.
  const rec = createRecorder({
    channels: [force],
    trigger: { mode: 'rising', channelId: 'ch1', level: 5 },
    preTriggerSeconds: 0.25,
  });
  const feed = [0, 0, 0, 0, 0, 0, 6, 7, 8];
  feed.forEach((value, i) => rec.push({ t: i * 0.1, channels: { ch1: value } }));
  assert.ok(rec.triggered());
  const run = rec.finish('Run 1', 'a', 0);
  // Trigger at t=0.6; keep samples from t>=0.35 -> 0.4,0.5,0.6,0.7,0.8.
  assert.equal(run.t.length, 5);
  assert.deepEqual(run.values[0], [0, 0, 6, 7, 8]);
}
{
  // Never triggered -> empty run, not a run of pre-trigger noise.
  const rec = createRecorder({
    channels: [force],
    trigger: { mode: 'falling', channelId: 'ch1', level: -5 },
  });
  [0, 1, 2].forEach((v, i) => rec.push({ t: i, channels: { ch1: v } }));
  assert.equal(rec.finish('r', 'a', 0).t.length, 0);
  assert.equal(rec.count(), 0);
}
{
  // Duration stops the recorder.
  const rec = createRecorder({ channels: [force], durationSeconds: 1 });
  for (let i = 0; i <= 20; i += 1) rec.push({ t: i * 0.1, channels: { ch1: i } });
  assert.ok(rec.finished());
  assert.ok(rec.finish('r', 'a', 0).t.length <= 12);
}
near(tareOffset([1, 2, 3, NaN]), 2);
assert.equal(tareOffset([]), 0);
assert.equal(nextRunLabel([]), 'Run 1');
assert.equal(nextRunLabel([{ label: 'Run 3' }, { label: 'trial' }]), 'Run 4');

// --- export -----------------------------------------------------------------
{
  const run = {
    id: 'a',
    label: 'Run 1',
    createdAt: 0,
    channels: [force],
    t: [0, 0.5],
    values: [[1, 2]],
  };
  assert.equal(
    serializeSensorRuns([run], { delimiter: ',', layout: 'wide' }),
    't (s),Force (N)\n0.0000,1.0000\n0.5000,2.0000',
  );
  assert.equal(
    serializeSensorRuns([run], { delimiter: '\t', layout: 'long' }),
    'run\tt (s)\tForce (N)\nRun 1\t0.0000\t1.0000\nRun 1\t0.5000\t2.0000',
  );
  assert.equal(serializeSensorRuns([], { delimiter: ',', layout: 'wide' }), '');
  // Two runs of different length pad the shorter one.
  const short = { ...run, id: 'b', label: 'Run 2', t: [0], values: [[9]] };
  const wide = serializeSensorRuns([run, short], { delimiter: ',', layout: 'wide' }).split('\n');
  assert.equal(wide[0], 'Run 1: t (s),Run 1: Force (N),Run 2: t (s),Run 2: Force (N)');
  assert.equal(wide[2], '0.5000,2.0000,,');
}
assert.equal(cell('a,"b"', ','), '"a,""b"""');
assert.equal(cell('a\tb', '\t'), 'a b');

// --- simulated signal -------------------------------------------------------
near(simulatedSignal(BUMP_WIDTH_S / 2).force, BUMP_PEAK_N, 1e-9);
near(simulatedSignal(BUMP_WIDTH_S + 0.1).force, 0);
near(simulatedSignal(BUMP_PERIOD_S + BUMP_WIDTH_S / 2).force, BUMP_PEAK_N, 1e-9);

// --- simulated scenes --------------------------------------------------------
{
  const walk = (since: number | null) => scenePosition('walk', 50, since);
  near(walk(null), WALK.near);
  near(walk(1.9), WALK.near);
  near(walk(6), WALK.far);
  near(walk(10), WALK.near);
  near(walk(30), WALK.near);
  const cart = (since: number | null) => scenePosition('cart', 50, since);
  near(cart(null), CART.start);
  near(cart(CART.release), CART.start);
  near(cart(CART.release + 1), CART.start + CART.acceleration / 2);
  near(cart(5), CART.end);
  near(scenePosition('hold', 50, 3), 0.2);
  const checks = Array.from({ length: 80 }, (_, index) => scenePosition('check', index * 0.05, null));
  assert.ok(Math.max(...checks) - Math.min(...checks) > 0.3, 'enough movement for the check');

  // As recorded: still, forward, still, backward, with no jumps.
  const rng = createRng(7);
  const t = Array.from({ length: 201 }, (_, index) => index * 0.05);
  const noisy = (position: number) => position + SCENE_NOISE_M * (2 * rng.next() - 1);
  const speeds = velocity(t, t.map((time) => noisy(walk(time))));
  const between = (from: number, to: number) => speeds.filter((_, index) => t[index] >= from && t[index] <= to);
  assert.ok(between(0.3, 1.7).every((v) => Math.abs(v) < 0.03), 'still at first');
  assert.ok(between(2.7, 4.3).every((v) => v > 0.4), 'away');
  assert.ok(between(5.3, 6.7).every((v) => Math.abs(v) < 0.03), 'still again');
  assert.ok(between(7.7, 9.3).every((v) => v < -0.4), 'back');
  assert.ok(speeds.every((v) => Math.abs(v) < 0.7), 'no jumps');

  // The rolling part gives the acceleration, in Sensor Lab and with the lesson's formulas.
  const x = t.map((time) => noisy(cart(time)));
  const roll = { min: CART.release + 0.25, max: CART.release + 1.4 };
  const lab = computeFit('linear', t, velocity(t, x), roll)!;
  near(lab.coefficients[1], CART.acceleration, 0.03);
  assert.ok(lab.rSquared > 0.99);
  const twoPoint = computeFit('linear', t, derivative(t, x), roll)!;
  assert.ok(Math.abs(twoPoint.coefficients[1] / lab.coefficients[1] - 1) < 0.05);

  // The motion starts with the run, and goes back to its start afterwards.
  const source = createSimulatedSource();
  let latest = Number.NaN;
  let ids: string[] = [];
  source.subscribe((sample) => {
    latest = sample.channels['sim-position'];
    ids = Object.keys(sample.channels);
  });
  const announced: string[][] = [];
  source.subscribeChannels((channels) => announced.push(channels.map(({ id }) => id)));
  const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
  await source.connect();
  source.setScene!('hold');
  source.setScene!('cart');
  await source.start(0.02);
  await wait(60);
  near(latest, CART.start, SCENE_NOISE_M);
  assert.deepEqual(ids, ['sim-position'], 'a scene has no force');
  await source.collect(0.02);
  await wait(CART.release * 1000 + 600);
  assert.ok(latest > CART.start + 0.05, 'the cart rolls after Collect');
  await source.collect(null);
  await wait(120);
  near(latest, CART.start, SCENE_NOISE_M);
  source.setScene!(null);
  await wait(120);
  assert.deepEqual(ids, ['sim-force', 'sim-position']);
  assert.deepEqual(announced, [['sim-force', 'sim-position'], ['sim-position'], ['sim-force', 'sim-position']]);
  await source.disconnect();
}

// --- axis ranges ------------------------------------------------------------
{
  const b = boundsOf([0, 10, NaN])!;
  near(b.min, -0.6);
  near(b.max, 10.6);
  assert.equal(boundsOf([]), null);
  const flat = boundsOf([2, 2])!;
  assert.ok(flat.max > flat.min);
  const z = zoomRange({ min: 0, max: 10 }, 0.5);
  near(z.min, 2.5);
  near(z.max, 7.5);
  const out = zoomRange({ min: 0, max: 10 }, 2);
  near(out.min, -5);
  near(out.max, 15);
  assert.deepEqual(withBound({ min: 0, max: 10 }, 'max', '5'), { min: 0, max: 5 });
  assert.equal(withBound({ min: 0, max: 10 }, 'max', '-1'), null);
  assert.equal(withBound({ min: 0, max: 10 }, 'min', 'abc'), null);
  // The analysis window starts on the zoomed view, limited to the run.
  assert.deepEqual(clampWindow({ min: 1, max: 3 }, { min: 0, max: 10 }), { min: 1, max: 3 });
  assert.deepEqual(clampWindow({ min: -2, max: 12 }, { min: 0, max: 10 }), { min: 0, max: 10 });
  assert.equal(clampWindow({ min: 20, max: 30 }, { min: 0, max: 10 }), null);
}

// --- functional fits --------------------------------------------------------
{
  const t = [0, 1, 2, 3, 4];
  const prop = fitProportional(t, t.map((x) => 2.5 * x))!;
  near(prop.k, 2.5);
  near(prop.rSquared, 1);
  // Window excludes the outlier at t = 4.
  const noisy = [0, 2, 4, 6, 100];
  near(fitProportional(t, noisy, { min: 0, max: 3 })!.k, 2);
  assert.equal(fitProportional([0], [1]), null);
  assert.equal(fitProportional([0, 0], [1, 2]), null);

  const lin = computeFit('linear', t, t.map((x) => 3 * x - 1), null, { x: 't', y: 'F' })!;
  assert.equal(lin.equation, 'F = 3·t − 1');
  near(lin.predict(10), 29, 1e-9);
  const quad = computeFit('quadratic', t, t.map((x) => x * x), null)!;
  near(quad.coefficients[2], 1, 1e-9);
  assert.match(quad.equation, /^y = 1·t² /);
  assert.equal(computeFit('none', t, t, null), null);
  assert.equal(computeFit('quadratic', [0, 1], [0, 1], null), null);
  const curve = sampleFit(lin, { min: 0, max: 4 }, 5);
  assert.equal(curve.length, 5);
  near(curve[4].y, 11, 1e-9);
}

// --- hover hit test ---------------------------------------------------------
{
  const scale = { x: (v: number) => v * 100, y: (v: number) => v * 10 };
  const pts = [
    { seriesKey: 'a', seriesLabel: 'A', x: 1, y: 1 },
    { seriesKey: 'a', seriesLabel: 'A', x: 2, y: 1 },
  ];
  assert.equal(nearestPoint(pts, 190, 12, scale)!.x, 2);
  assert.equal(nearestPoint(pts, 105, 5, scale)!.x, 1);
  // Beyond the pixel radius there is no hover.
  assert.equal(nearestPoint(pts, 150, 10, scale, 20), null);
  assert.equal(nearestPoint([], 0, 0, scale), null);
}

// --- smart label placement --------------------------------------------------
{
  const bounds = { x: 0, y: 0, width: 400, height: 300 };
  const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
    a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  const inBounds = (b: { x: number; y: number; width: number; height: number }) =>
    b.x >= 0 && b.y >= 0 && b.x + b.width <= 400 && b.y + b.height <= 300;

  // Two nearby points: the second label must not sit on the first.
  const two = placeLabels(
    [
      { cx: 200, cy: 150, width: 120, height: 20 },
      { cx: 210, cy: 152, width: 120, height: 20 },
    ],
    bounds,
  );
  assert.ok(!overlap(two[0], two[1]));
  assert.ok(two.every(inBounds));

  // A point in the top-right corner gets a label that stays inside the plot.
  const corner = placeLabels([{ cx: 395, cy: 5, width: 120, height: 20 }], bounds)[0];
  assert.ok(inBounds(corner));

  // Several close points all find separate spots.
  const crowd = placeLabels(
    [0, 1, 2, 3].map((i) => ({ cx: 200 + i * 4, cy: 150 + i * 3, width: 110, height: 20 })),
    bounds,
  );
  for (let i = 0; i < crowd.length; i += 1) {
    for (let j = i + 1; j < crowd.length; j += 1) assert.ok(!overlap(crowd[i], crowd[j]), `${i} vs ${j}`);
  }

  // A label avoids an occupied box (another point marker).
  const marker = { x: 212, y: 120, width: 16, height: 16 };
  const avoid = placeLabels([{ cx: 200, cy: 150, width: 120, height: 20 }], bounds, [marker])[0];
  assert.ok(!overlap(avoid, marker));
}

// --- digital decoder: Motion Detector + Photogate edges -> samples ------------
{
  const DIG1 = NGIO_CHANNEL_ID.DIGITAL1;
  const DIG2 = NGIO_CHANNEL_ID.DIGITAL2;
  const MOTION = 2;
  const GATE = 4;
  const ticksFor = (seconds: number) => Math.round(seconds / NGIO_EDGE_TICK_SECONDS);
  // Round trip of a target at 1 m, at the default 20 C.
  const oneMeter = ticksFor((2 * 1) / speedOfSound(20));

  assert.deepEqual(
    digitalChannels({ [DIG1]: MOTION, [DIG2]: GATE }).map((c) => [c.id, c.unit]),
    [
      ['dig1', 'm'],
      ['dig2', 'blocked = 1'],
    ],
  );
  assert.deepEqual(digitalChannels({ [DIG1]: 0 }), [], 'an empty port gives no channel');
  assert.deepEqual(digitalChannels({ [DIG1]: 999 }), [], 'an unknown sensor gives no channel');
  assert.ok(hasPeriodicSensor({ [DIG1]: MOTION }));
  assert.ok(!hasPeriodicSensor({ [DIG1]: GATE, [DIG2]: GATE }));

  // A ping and its echo make one distance, stamped at the ping.
  {
    const decoder = createDigitalDecoder({ [DIG1]: MOTION });
    assert.equal(decoder.push({ edge: 0, channel: DIG1, ticks: 1000 }), null, 'a ping alone is no sample');
    const sample = decoder.push({ edge: 1, channel: DIG1, ticks: 1000 + oneMeter })!;
    near(sample.channels.dig1, 1, 0.002);
    near(sample.t, 0, 1e-12);

    // A ping that never got an echo is dropped, not paired with the next ping.
    decoder.push({ edge: 0, channel: DIG1, ticks: 500000 });
    decoder.push({ edge: 0, channel: DIG1, ticks: 600000 });
    const next = decoder.push({ edge: 1, channel: DIG1, ticks: 600000 + oneMeter })!;
    near(next.channels.dig1, 1, 0.002);
    near(next.t, (600000 - 1000) * NGIO_EDGE_TICK_SECONDS, 1e-9);

    // An echo outside the detector's range is a dropout, shown as NaN.
    decoder.push({ edge: 0, channel: DIG1, ticks: 700000 });
    const lost = decoder.push({ edge: 1, channel: DIG1, ticks: 700000 + ticksFor(0.0001) })!;
    assert.ok(Number.isNaN(lost.channels.dig1));
    // An echo with no ping before it is ignored.
    assert.equal(decoder.push({ edge: 1, channel: DIG1, ticks: 800000 }), null);
  }

  // Gates: the first edge is the clear level; a different level is blocked.
  {
    const decoder = createDigitalDecoder({ [DIG1]: GATE, [DIG2]: GATE });
    const start = decoder.push({ edge: 1, channel: DIG1, ticks: 100 })!;
    assert.equal(start.channels.dig1, 0);
    assert.ok(Number.isNaN(start.channels.dig2), 'a gate not heard from yet is unknown');
    decoder.push({ edge: 1, channel: DIG2, ticks: 100 });
    const cut = decoder.push({ edge: 0, channel: DIG1, ticks: 100 + ticksFor(0.5) })!;
    assert.equal(cut.channels.dig1, 1);
    assert.equal(cut.channels.dig2, 0, 'the other gate keeps its own state');
    near(cut.t, 0.5, 1e-9);
    const restored = decoder.push({ edge: 1, channel: DIG1, ticks: 100 + ticksFor(0.52) })!;
    assert.equal(restored.channels.dig1, 0);
  }

  // A mixed pair shares one timeline and one sample shape.
  {
    const decoder = createDigitalDecoder({ [DIG1]: MOTION, [DIG2]: GATE });
    decoder.push({ edge: 1, channel: DIG2, ticks: 0 });
    decoder.push({ edge: 0, channel: DIG1, ticks: 1000 });
    const sample = decoder.push({ edge: 1, channel: DIG1, ticks: 1000 + oneMeter })!;
    assert.deepEqual(Object.keys(sample.channels).sort(), ['dig1', 'dig2']);
    assert.equal(sample.channels.dig2, 0);
    near(sample.channels.dig1, 1, 0.002);
  }

  // Sample times never run backwards: a gate edge between a ping and its echo
  // would otherwise be followed by a sample stamped at the earlier ping.
  {
    const decoder = createDigitalDecoder({ [DIG1]: MOTION, [DIG2]: GATE });
    decoder.push({ edge: 1, channel: DIG2, ticks: 0 });
    decoder.push({ edge: 0, channel: DIG1, ticks: ticksFor(0.001) });
    const gate = decoder.push({ edge: 0, channel: DIG2, ticks: ticksFor(0.002) })!;
    const echo = decoder.push({ edge: 1, channel: DIG1, ticks: ticksFor(0.001) + oneMeter })!;
    assert.ok(echo.t >= gate.t);
  }

  // The 32-bit capture clock wraps; time keeps counting through it.
  {
    const decoder = createDigitalDecoder({ [DIG1]: GATE });
    decoder.push({ edge: 1, channel: DIG1, ticks: 0xffffff00 });
    const across = decoder.push({ edge: 0, channel: DIG1, ticks: 0x100 })!;
    near(across.t, 0x200 * NGIO_EDGE_TICK_SECONDS, 1e-12);
  }

  // Holding the last values fills quiet time, and says nothing before any value.
  {
    const decoder = createDigitalDecoder({ [DIG1]: GATE });
    assert.equal(decoder.hold(1), null);
    decoder.push({ edge: 1, channel: DIG1, ticks: 0 });
    const held = decoder.hold(2)!;
    assert.equal(held.channels.dig1, 0);
    assert.equal(held.t, 2);
    assert.equal(decoder.hold(1)!.t, 2, 'a held sample never goes back in time');
  }

  // Edges from a port with no sensor are ignored.
  {
    const decoder = createDigitalDecoder({ [DIG1]: GATE });
    assert.equal(decoder.push({ edge: 1, channel: DIG2, ticks: 10 }), null);
  }
}

// --- pre-built labs ---------------------------------------------------------
{
  const ids = SENSOR_LABS.map((lab) => lab.id);
  assert.equal(new Set(ids).size, ids.length, 'lab ids are unique');
  const page = readFileSync(new URL('../../src/pages/measurement/sensor-lab.mdx', import.meta.url), 'utf8');
  const notes = [...page.matchAll(/<LabNotes lab="([^"]+)">/g)].map(([, id]) => id);
  assert.deepEqual(notes.sort(), [GUIDE_NOTES, ...ids].sort(), 'every lab has its equipment and steps on the page');
  const durations = ['manual', '2', '5', '10', '30'];
  SENSOR_LABS.forEach((lab) => {
    assert.ok(lab.needs.includes(lab.recording.graph), `${lab.id} graphs a quantity it needs`);
    assert.ok(durations.includes(lab.recording.duration), `${lab.id} duration is one the menu offers`);
    assert.ok(Number.isFinite(lab.recording.trigger.level), `${lab.id} trigger level`);
    assert.equal(findLab(lab.id), lab);
  });
  assert.equal(findLab('no-such-lab'), null);

  const gate = (id: string): SensorChannel => ({ id, name: id, unit: 'blocked = 1', quantity: 'Beam' });
  const motion: SensorChannel = { id: 'dig1', name: 'Motion', unit: 'm', quantity: 'Position' };
  const marble = findLab('marble-drop')!;

  // Two gates satisfy the marble drop, which graphs the first and triggers on it.
  const ready = resolveLab(marble, [gate('dig1'), gate('dig2')]);
  assert.deepEqual(ready.missing, []);
  assert.equal(ready.channelId, 'dig1');
  assert.equal(ready.triggerMode, 'rising');
  assert.equal(ready.triggerLevel, '0.5');
  assert.equal(ready.duration, '2');

  // One gate is not enough, and the shortfall says how many.
  assert.deepEqual(resolveLab(marble, [gate('dig1')]).missing, ['a Beam sensor']);
  assert.deepEqual(resolveLab(marble, []).missing, ['2 more Beam sensors']);

  // The lab still loads with nothing connected: settings apply, no channel is picked.
  const none = resolveLab(marble, []);
  assert.equal(none.channelId, null);
  assert.equal(none.duration, '2');

  // A mixed set picks the channel of the quantity the lab graphs.
  const mixed = resolveLab(marble, [motion, gate('dig2'), gate('ch1')]);
  assert.equal(mixed.channelId, 'dig2');
  assert.deepEqual(mixed.missing, []);
}

// --- derived channels and plot choices ----------------------------------------
{
  const channels: SensorChannel[] = [
    { id: 'ch1', name: 'Force Plate (CH 1)', unit: 'N', quantity: 'Force' },
    { id: 'ch2', name: 'Force Plate (CH 2)', unit: 'N', quantity: 'Force' },
    { id: 'dig1', name: 'Motion Detector (DIG 1)', unit: 'm', quantity: 'Position' },
  ];
  const all = withDerived(channels);
  assert.deepEqual(all.slice(3).map((entry) => [entry.id, entry.name, entry.unit]), [
    ['dig1:velocity', 'Velocity (DIG 1)', 'm/s'],
  ]);
  assert.equal(baseId('dig1:velocity'), 'dig1');

  // Constant speed gives that speed, at the ends too and at slow sampling.
  for (const step of [0.05, 1]) {
    const t = Array.from({ length: 20 }, (_, i) => i * step);
    velocity(t, t.map((time) => 2 - 0.5 * time)).forEach((v) => assert.ok(Math.abs(v + 0.5) < 1e-9, `${v}`));
  }
  const gap = velocity([0, 0.05, 0.1], [1, Number.NaN, 1.2]);
  assert.ok(Number.isNaN(gap[1]));
  assert.ok(Math.abs(gap[0] - 2) < 1e-9);
  assert.ok(Number.isNaN(velocity([0], [1])[0]));

  const first = { key: 1, show: null };
  assert.deepEqual(shownIds(first, all, ''), ['ch1', 'ch2'], 'alike sensors share a graph');
  assert.deepEqual(shownIds(first, all, 'dig1'), ['dig1']);
  assert.deepEqual(shownIds({ key: 1, show: [] }, all, ''), [], 'an empty choice stays empty');
  assert.deepEqual(shownIds({ key: 1, show: ['gone'] }, all, ''), ['ch1', 'ch2']);
  assert.deepEqual(toggled(['ch1'], 'dig1'), ['ch1', 'dig1']);
  assert.deepEqual(toggled(['ch1', 'dig1'], 'ch1'), ['dig1']);
  assert.deepEqual(nextPlot([first], all, 'dig1'), { key: 2, show: ['dig1:velocity'] }, 'velocity goes under its position');
  assert.deepEqual(nextPlot([first, { key: 2, show: ['dig1'] }], all, ''), { key: 3, show: ['dig1:velocity'] });
  assert.deepEqual(nextPlot([first, { key: 2, show: ['dig1:velocity'] }], all, 'dig1'), { key: 3, show: ['ch1'] });
}

// --- sample rates -------------------------------------------------------------
{
  assert.equal(wantedPeriod(null, false), 0.05, 'live readouts stay quick');
  assert.equal(wantedPeriod(null, true), 1, 'an idle Motion Detector clicks once a second');
  assert.equal(wantedPeriod(0.02, true), 0.02, 'collecting uses the chosen rate');
  assert.ok(rateChoices(false).includes(100));
  assert.equal(Math.max(...rateChoices(true)), 50);
}

// --- analog and digital together ----------------------------------------------
{
  const merger = createMixedMerger([{ id: 'dig1', name: 'Motion', unit: 'm', quantity: 'Position' }]);
  assert.equal(merger.pushAnalog({ t: 0, channels: { ch1: 5 } }), null);
  merger.pushDigital({ t: 0, channels: { dig1: 2.26 } });
  // A period's row carries the distance measured in that same period.
  assert.deepEqual(merger.pushAnalog({ t: 0.05, channels: { ch1: 6 } }), {
    t: 0,
    channels: { ch1: 5, dig1: 2.26 },
  });
  const quiet = createMixedMerger([{ id: 'dig1', name: 'Gate', unit: '', quantity: 'Beam' }]);
  quiet.pushAnalog({ t: 0, channels: {} });
  assert.ok(Number.isNaN(quiet.pushAnalog({ t: 1, channels: {} })!.channels.dig1), 'nothing yet');
}

// --- analog sensors -----------------------------------------------------------
{
  const record = parseSensorRecord(FORCE_PLATE_RECORD)!;
  const magnet = parseSensorRecord(MAGNET_RECORD)!;
  const decoder = createAnalogDecoder({ 1: 51 }, { 1: record }, 0.25);
  assert.deepEqual(decoder.channels, [
    { id: 'ch1', name: 'Force Plate (CH 1)', unit: 'N', quantity: 'Force', scales: record.scales },
  ]);

  // Captured means: about 13118 empty, 22637 with a person of about 160 lb.
  const [empty] = decoder.push({ counter: 254, channels: [1], rows: [[13118]] });
  const [loaded] = decoder.push({ counter: 255, channels: [1], rows: [[22637]] });
  assert.equal(empty.t, 0);
  assert.equal(loaded.t, 0.25);
  assert.ok(Math.abs(loaded.channels.ch1 - empty.channels.ch1 - 726) < 2);

  // The counter wraps, and a lost blob still takes its time.
  assert.equal(decoder.push({ counter: 0, channels: [1], rows: [[13100]] })[0].t, 0.5);
  assert.equal(decoder.push({ counter: 2, channels: [1], rows: [[13100]] })[0].t, 1);

  // Different sensors side by side, each by its own record, CH 3 included.
  const mixed = createAnalogDecoder({ 1: 51, 3: 45 }, { 1: record, 3: magnet }, 0.05);
  assert.deepEqual(
    mixed.channels.map((entry) => [entry.id, entry.unit, entry.quantity]),
    [['ch1', 'N', 'Force'], ['ch3', 'mT', 'Magnetic field']],
  );
  const [row] = mixed.push({ counter: 0, channels: [1, 3], rows: [[13107, 32290]] });
  assert.ok(Math.abs(row.channels.ch1) < 0.1);
  assert.ok(Math.abs(row.channels.ch3 - 0.066) < 0.005);

  // With no readable record, a Force Plate uses the measured defaults and any
  // other sensor shows volts.
  const bare = createAnalogDecoder({ 1: 51, 2: 9 }, {}, 0.05);
  assert.deepEqual(bare.channels.map((entry) => entry.unit), ['N', 'V']);
  assert.ok(Math.abs(bare.push({ counter: 0, channels: [1, 2], rows: [[13100, 32768]] })[0].channels.ch2 - 2.5) < 1e-9);

  // Switching units goes back through the voltage.
  const [newtons, pounds] = record.scales;
  assert.ok(Math.abs(convertValue(1000, newtons, pounds) - 224.81) < 0.01);
  assert.ok(Math.abs(convertValue(convertValue(712, newtons, pounds), pounds, newtons) - 712) < 1e-3);

  // Calibration composes with the gain in force and refuses bad input.
  const first = calibrateForce(650, 70);
  assert.ok(first.ok && Math.abs(first.gain - (70 * 9.80665) / 650) < 1e-9);
  const again = calibrateForce(70 * 9.80665, 70, first.ok ? first.gain : 1);
  assert.ok(first.ok && again.ok && Math.abs(again.gain - first.gain) < 1e-9);
  assert.equal(calibrateForce(9.8, 1).ok, false, 'too light');
  assert.equal(calibrateForce(0, 70).ok, false, 'empty plate');
  assert.equal(calibrateForce(650, Number.NaN).ok, false);
  assert.equal(readStoredGain(null), 1);
  assert.equal(readStoredGain('junk'), 1);
  assert.equal(readStoredGain('1.05'), 1.05);
}

// --- resizable layout ----------------------------------------------------------
{
  assert.ok(plotHeight(DEFAULT_LAYOUT, 0, 1) > plotHeight(DEFAULT_LAYOUT, 0, 2), 'a lone graph is taller');
  assert.equal(plotHeight({ ...DEFAULT_LAYOUT, heights: [null, 300] }, 1, 2), 300);

  // On the page only the graph above the divider changes; fullscreen trades.
  assert.deepEqual(dragDivider([250, 250], 0, 60, false), [310, 250]);
  assert.deepEqual(dragDivider([250, 250], 0, -500, false), [140, 250]);
  assert.deepEqual(dragDivider([400, 400], 0, 100, true), [500, 300]);
  assert.deepEqual(dragDivider([400, 400], 0, 900, true), [660, 140]);
  assert.deepEqual(dragDivider([400, 400], 1, 50, true), [400, 400], 'nothing below to trade with');

  assert.equal(withSensorsWidth(DEFAULT_LAYOUT, 9999).sensorsWidth, 480);
  assert.equal(withSensorsWidth(DEFAULT_LAYOUT, 100).sensorsWidth, 140);
  const closed = withSensorsWidth({ ...DEFAULT_LAYOUT, sensorsWidth: 260 }, 20);
  assert.deepEqual([closed.sensorsShown, closed.sensorsWidth], [false, 260], 'closing keeps the width');

  assert.deepEqual(parseLayout(JSON.stringify(closed)), closed);
  const both = { ...DEFAULT_LAYOUT, marks: { points: true, lines: true } };
  assert.deepEqual(parseLayout(JSON.stringify(both)), both);
  assert.deepEqual(parseLayout('{"marks":{"points":false,"lines":false}}'), DEFAULT_LAYOUT, 'never neither');

  const at = (...xs: number[]) => xs.map((x) => ({ x }));
  assert.deepEqual(lineRuns(at()), []);
  assert.deepEqual(lineRuns(at(1)), [at(1)]);
  assert.deepEqual(lineRuns(at(0, 1, 2, 3)), [at(0, 1, 2, 3)]);
  assert.deepEqual(lineRuns(at(0, 1, 2, 6, 7)), [at(0, 1, 2), at(6, 7)], 'a dropout breaks the line');
  for (const junk of [null, 'junk', '3', '{"sensorsWidth":"x","heights":4}']) {
    assert.deepEqual(parseLayout(junk), DEFAULT_LAYOUT);
  }
}

// --- a run in Nook Sheets ------------------------------------------------------
{
  const position = (id: string, name: string): SensorChannel => ({ id, name, unit: 'm', quantity: 'Position' });
  const run = {
    id: 'r1',
    label: 'Run 1',
    createdAt: 0,
    channels: [position('dig1', 'Motion Detector (DIG 1)'), force],
    t: [0, 0.05000000000000071, 0.1, 0.15],
    // A run read back from local storage has null where a reading was missing.
    values: [[0.2512345678901234, Number.NaN, 0, null as unknown as number], [1, 2, 3, 1 / 3]],
  };
  const cellsOf = (...args: Parameters<typeof sheetTable>) => {
    const workbook = parseWorkbook(serializeWorkbook(tableWorkbook(sheetTable(...args))));
    const at = (address: string) => {
      const { row, col } = parseCellName(address)!;
      return workbook.sheets[0].cells.get(cellKey(row, col));
    };
    return { workbook, at };
  };

  const whole = cellsOf([run]);
  assert.equal(whole.workbook.title, 'Sensor Lab Run 1');
  assert.deepEqual(
    ['A1', 'B1', 'C1', 'D1'].map((address) => whole.at(address)?.v),
    ['Time (s)', 'Position (m)', 'Force (N)', undefined],
  );
  assert.equal(whole.at('A3')?.v, run.t[1], 'full precision');
  assert.equal(whole.at('B2')?.v, run.values[0][0], 'full precision');
  assert.equal(whole.at('C5')?.v, 1 / 3, 'full precision');
  assert.equal(whole.at('B3'), undefined, 'a missing reading is blank');
  assert.equal(whole.at('B4')?.v, 0, 'a real zero stays');
  assert.equal(whole.at('B5'), undefined, 'a missing reading from storage is blank');
  assert.equal(whole.at('A3')?.style?.numberFormat, '0.00');
  assert.equal(whole.at('B2')?.style?.numberFormat, '0.000');

  const part = cellsOf([run], { min: 0.05, max: 0.1 });
  assert.deepEqual(
    ['A2', 'A3', 'A4'].map((address) => part.at(address)?.v),
    [run.t[1], run.t[2], undefined],
    'only the interval',
  );
  assert.equal(part.at('C2')?.v, 2);

  const headings = (channels: SensorChannel[]) =>
    sheetTable([{ ...run, channels, values: channels.map(() => run.t) }]).columns.map(({ heading }) => heading);
  assert.deepEqual(headings([run.channels[0], position('dig2', 'Motion Detector (DIG 2)'), force]), [
    'Time (s)',
    'Position DIG 1 (m)',
    'Position DIG 2 (m)',
    'Force (N)',
  ]);

  const both = cellsOf([run, { ...run, label: 'Run 2', t: [0], values: [[0.5], [4]] }]);
  assert.deepEqual(
    ['A1', 'D1', 'E1'].map((address) => both.at(address)?.v),
    ['Run 1: Time (s)', 'Run 2: Time (s)', 'Run 2: Position (m)'],
  );
  assert.equal(both.at('E2')?.v, 0.5);
  assert.equal(both.at('D3'), undefined, 'a shorter run ends');

  const at60Hz = Array.from({ length: 5 }, (_, index) => index / 60);
  assert.equal(sheetTable([{ ...run, channels: [], values: [], t: at60Hz }]).columns[0].decimals, 3);

  assert.equal(tableProblem(sheetTable([run])), null);
  assert.ok(tableProblem(sheetTable([run], { min: 5, max: 6 })), 'nothing selected');
  const long = (length: number) => ({
    title: '',
    columns: [{ heading: 't', values: Array.from({ length }, (_, index) => index), decimals: 2 }],
  });
  assert.equal(tableWorkbook(long(5000)).sheets[0].rows, 5001);
  assert.ok(tableProblem(long(60_000)), 'too long for a sheet');
}

// --- finding the walk and the roll -----------------------------------------------
const cartTimes = Array.from({ length: 101 }, (_, i) => i * 0.05);
const cartRun = ({ a = 0.8, release = 1, push = 0, start = 0.2, end = 1.4, bounce = 0, noise = 0.001 } = {}) => {
  const rng = createRng(3);
  let hit = 0;
  return cartTimes.map((time) => {
    const since = Math.max(0, time - release);
    let x = start + push * since + 0.5 * a * since ** 2;
    if (x >= end) {
      hit ||= time;
      const after = time - hit;
      x = Math.min(end, end - bounce * after + 0.5 * a * after ** 2);
    }
    return x + rng.range(-noise, noise);
  });
};
const changed = (values: number[], at: (index: number) => number | null) => values.map((value, i) => at(i) ?? value);
{
  const rollProblem = (x: number[]) => {
    const roll = findRoll(cartTimes, x);
    return roll.ok ? null : roll.problem;
  };
  for (const a of [0.3, 0.5, 0.8, 1.5]) {
    const roll = findRoll(cartTimes, cartRun({ a, noise: 0.002 }));
    assert.ok(roll.ok);
    near(roll.acceleration, a, 0.05 * a);
  }
  assert.equal(rollProblem(cartRun({ bounce: 0.6 })), null, 'a bounce at the stop');
  assert.equal(rollProblem(changed(cartRun(), (i) => (i === 80 ? 3 : null))), null, 'a bad echo after the roll');
  assert.equal(rollProblem(changed(cartRun(), (i) => (i === 35 || i === 40 ? NaN : null))), null, 'two gaps');
  assert.equal(rollProblem(changed(cartRun(), (i) => (i === 35 ? 2.5 : null))), 'echo');
  assert.equal(rollProblem(changed(cartRun(), (i) => (i % 3 ? null : NaN))), 'gaps');
  assert.equal(rollProblem(cartTimes.map(() => NaN)), 'gaps');
  assert.equal(rollProblem([]), 'gaps');
  assert.equal(rollProblem(cartRun({ push: 0.4 })), 'pushed');
  assert.equal(rollProblem(cartRun({ a: 0.02, push: 0.5 })), 'pushed', 'a level track');
  assert.equal(rollProblem(cartRun({ start: 0.1 })), 'close');
  assert.equal(rollProblem(cartRun({ release: 9 })), 'still');
  assert.equal(rollProblem(cartRun({ release: -0.5 })), 'early');
  assert.equal(rollProblem(cartRun({ end: 0.45 })), 'short');
  assert.equal(rollProblem(cartRun().map((x) => 1.6 - x)), 'wrong-way');

  const times = Array.from({ length: 201 }, (_, i) => i * 0.05);
  const rng = createRng(4);
  const walk = times.map((time) => scenePosition('walk', 0, time) + 0.02 * Math.sin(time * 5) + rng.range(-0.004, 0.004));
  const isLate = (i: number) => i > 120;
  assert.equal(walkProblem(times, walk), null);
  assert.equal(walkProblem(times, changed(walk, (i) => (i === 60 ? 4 : i % 25 === 3 ? NaN : null))), null, 'a bad echo and gaps');
  assert.equal(walkProblem(times, changed(walk, (i) => (i % 3 ? null : NaN))), 'gaps');
  assert.equal(walkProblem(times, times.map(() => 1)), 'still');
  assert.equal(walkProblem(times, changed(walk, (i) => (isLate(i) ? 2.5 : null))), 'no-back');
  assert.equal(walkProblem(times, changed(walk, (i) => (isLate(i) ? null : 2.5))), 'no-away');
  assert.equal(walkProblem(times, times.map((time) => 1.8 - 0.8 * Math.cos((time * Math.PI) / 5))), 'no-pause');
  const person = findRoll(times, walk);
  assert.ok(!person.ok && person.problem === 'uneven', 'a person is not a cart');

  assert.deepEqual(withoutJumps([1, 1.01, 3, 1.02, 1.03]), [1, 1.01, NaN, 1.02, 1.03]);
  const straight = { min: 1.2, max: 2.4 };
  assert.equal(windowProblem(straight, straight), null);
  assert.equal(windowProblem({ min: 1.4, max: 2.3 }, straight), null);
  assert.equal(windowProblem({ min: 0.5, max: 2.3 }, straight), 'before');
  assert.equal(windowProblem({ min: 1.3, max: 2.8 }, straight), 'after');
  assert.equal(windowProblem({ min: 1.6, max: 2 }, straight), 'narrow');
}

// --- sample runs: the lab and the lesson find the same acceleration ----------------------
{
  const walk = sampleRun('walk');
  assert.equal(walkProblem(walk.t, walk.values[0]), null);
  assert.equal(walk.t.at(-1), Number(RUN_SECONDS.walk));
  const cart = sampleRun('cart');
  assert.deepEqual(cart, sampleRun('cart'), 'the same every time');
  const roll = findRoll(cart.t, cart.values[0]);
  assert.ok(roll.ok);
  near(roll.acceleration, CART.acceleration, 0.02);
  // The lesson: average velocity between neighbouring readings, placed at the middle time.
  const inside = cart.t.flatMap((time, i) => (time >= roll.straight.min && time <= roll.straight.max ? [i] : []));
  const pairs = inside.slice(1).map((i) => [
    (cart.t[i] + cart.t[i - 1]) / 2,
    (cart.values[0][i] - cart.values[0][i - 1]) / (cart.t[i] - cart.t[i - 1]),
  ]);
  const lesson = computeFit('linear', pairs.map(([time]) => time), pairs.map(([, v]) => v), { min: 0, max: 9 });
  near(lesson!.coefficients[1] / roll.acceleration, 1, 0.05);
}

// --- the guide's checks -------------------------------------------------------------------
{
  const lab = (change: Partial<LabState>): LabState => ({ ...NO_LAB, connection: 'ready', ...change });
  const check = (id: string, change: Partial<LabState>) => MOTION_GUIDE.find((step) => step.id === id)!.check!(lab(change));
  const isDone = (id: string, change: Partial<LabState>) => check(id, change).done;
  const problem = (id: string, change: Partial<LabState>) => {
    const result = check(id, change);
    assert.equal(result.done, false);
    return result.problem;
  };

  assert.ok(isDone('connect', {}));
  assert.equal(problem('connect', { connection: 'off' }), undefined);
  assert.match(problem('connect', { connection: 'empty' })!, /DIG 1/);
  assert.match(problem('connect', { connection: 'error' })!, /Logger Pro/);
  assert.equal(problem('connect', { connection: 'linking' }), undefined);

  // Once a second, as a Motion Detector reports between runs.
  const seconds = (x: number[]) => ({ live: { t: x.map((_, i) => i), x } });
  assert.ok(isDone('reading', seconds([0.5, 0.5, 0.7, 0.95, 1])));
  assert.ok(!isDone('reading', seconds([0.5, 0.5, 0.52, 0.5, 0.51])));
  assert.ok(!isDone('reading', seconds([0.5, 0.5, 3, 0.5, 0.51])), 'one bad echo');
  assert.ok(!isDone('reading', seconds([])));
  assert.match(problem('reading', seconds([NaN, NaN, NaN, NaN, NaN]))!, /echo/);

  assert.ok(isDone('ramp', seconds([0.6, 0.4, 0.2, 0.201, 0.2, 0.199])));
  assert.ok(!isDone('ramp', seconds([0.2, 0.2])), 'too soon');
  assert.ok(!isDone('ramp', seconds([0.2, 0.25, 0.3, 0.35])), 'moving');
  assert.match(check('ramp', seconds([0.1, 0.1, 0.1, 0.1])).progress!, /15 cm/);
  assert.match(check('ramp', seconds([2, 2, 2, 2])).progress!, /20 cm/);
  assert.match(check('ramp', seconds([NaN, NaN, NaN, NaN])).progress!, /echo/);

  const runOf = (motion: 'walk' | 'cart', id: string = motion) => {
    const { t, values } = sampleRun(motion);
    return { id, t, x: values[0] };
  };
  const [walk, cart] = [runOf('walk'), runOf('cart')];
  assert.ok(isDone('walk', { run: walk }));
  assert.ok(!isDone('walk', { run: walk, elapsed: 3 }), 'still recording');
  assert.equal(check('walk', { elapsed: 3 }).progress, 'Walk away.');
  assert.equal(problem('walk', { run: cart }), WALK_ADVICE['no-back']);
  assert.equal(problem('walk', {}), undefined);
  assert.ok(isDone('cart', { run: cart }));
  assert.ok(problem('cart', { run: walk }), 'a walk is not a roll');
  assert.equal(problem('cart', { run: { id: 'pushed', t: cartTimes, x: cartRun({ push: 0.4 }) } }), ROLL_ADVICE.pushed);

  assert.ok(isDone('add', { graphs: [['Position'], ['Velocity']] }));
  assert.equal(problem('add', { graphs: [['Position']] }), undefined);
  assert.match(problem('add', { graphs: [['Position'], ['Force']] })!, /Velocity/);

  const analysis = { quantity: 'Velocity', window: { min: 1.3, max: 2.3 }, fit: 'none' as const, slope: null };
  assert.ok(isDone('select', { run: cart, analysis }));
  assert.equal(problem('select', { run: cart }), undefined);
  assert.match(problem('select', { run: cart, analysis: { ...analysis, quantity: 'Position' } })!, /not the velocity graph/);
  assert.equal(problem('select', { run: cart, analysis: { ...analysis, window: { min: 0, max: 5 } } }), undefined, 'no line moved yet');
  assert.equal(problem('select', { run: cart, analysis: { ...analysis, window: { min: 0.5, max: 5 } } }), WINDOW_ADVICE.before);
  assert.ok(problem('select', { run: walk, analysis }), 'the wrong run');
  assert.ok(isDone('fit', { run: cart, analysis: { ...analysis, fit: 'linear', slope: 0.8 } }));
  assert.equal(problem('fit', { run: cart, analysis }), undefined);
  assert.match(problem('fit', { run: cart, analysis: { ...analysis, fit: 'quadratic' } })!, /Linear fit/);
  assert.ok(isDone('sheets', { run: cart, sentRunId: 'cart' }));
  assert.ok(!isDone('sheets', { run: cart, sentRunId: 'another' }));

  for (const { question } of MOTION_GUIDE) {
    if (question) assert.equal(question.choices.filter(({ wrong }) => wrong === undefined).length, 1);
  }

  // Following it from start to end.
  const guide = new GuideRun(MOTION_GUIDE, NEW_GUIDE);
  const at = () => guide.step?.id;
  guide.look(NO_LAB);
  assert.equal(guide.target, 'connect');
  guide.look({ ...NO_LAB, supportsUsb: false });
  assert.equal(guide.target, 'simulated');
  assert.match(guide.body[0], /Chrome or Edge/);
  guide.look(lab({}));
  assert.equal(guide.phase, 'done');
  guide.goTo(1);
  guide.look(lab({ connection: 'off' }));
  assert.match(guide.missing!, /Connect LabQuest/);
  assert.equal(at(), 'reading', 'an unplugged detector keeps the step');
  guide.look(lab({ connection: 'empty' }));
  assert.match(guide.missing!, /DIG 1/);
  guide.look(lab(seconds([0.5, 0.5, 0.7, 0.95, 1])));
  assert.equal(guide.phase, 'done');

  guide.look(lab({ run: runOf('walk', 'old') }));
  guide.goTo(2);
  guide.look(lab({ run: runOf('walk', 'old') }));
  assert.equal(guide.phase, 'open', 'a run from before the step does not count');
  guide.look(lab({ run: walk }));
  assert.equal(guide.phase, 'done');
  assert.equal(guide.progress.runs.walk, 'walk');

  const reopened = new GuideRun(MOTION_GUIDE, { ...NEW_GUIDE, index: 2 }, undefined, lab({ run: walk }));
  reopened.look(lab({ run: walk }));
  assert.equal(reopened.phase, 'open', 'nor does it after the page is loaded again');

  guide.goTo(3);
  guide.choose(0);
  assert.equal(guide.phase, 'open');
  assert.ok(guide.result.problem);
  guide.choose(1);
  assert.equal(guide.progress.outcomes.position, 'done');

  guide.goTo(7);
  guide.markShown('shown', 'sample-cart');
  assert.equal(guide.progress.runs.cart, 'sample-cart');
  guide.look(lab({ run: cart }));
  guide.goTo(8);
  guide.look(lab({ run: cart, analysis }));
  assert.deepEqual(guide.progress.window, analysis.window);
  assert.equal(guide.progress.outcomes.select, 'done');

  // Another run of the cart needs another selection.
  guide.goTo(7);
  assert.equal(guide.phase, 'already');
  guide.look(lab({ run: runOf('cart', 'second') }));
  assert.equal(guide.progress.runs.cart, 'second');
  assert.equal(guide.progress.window, null);
  assert.equal(guide.progress.outcomes.select, undefined);

  assert.ok(isGuideLink(new URL(motionLesson.link!.href, 'https://example.com').search));
  assert.ok(isGuideLink('?guide=motion') && isGuideLink('?a=1&guide=motion'));
  assert.ok(!isGuideLink('') && !isGuideLink('?guide=other'));
  assert.deepEqual(readGuide(writeGuide(true, guide.progress)), { isOpen: true, progress: guide.progress });
  for (const bad of [null, '', '{}', 'null', writeGuide(true, NEW_GUIDE).replace('connect', 'other')]) {
    assert.deepEqual(readGuide(bad), { isOpen: false, progress: NEW_GUIDE });
  }
  guide.goTo(11);
  assert.equal(guide.step, null);
  assert.ok(guide.progress.finished);
}

console.log('Sensor lab library tests passed.');
