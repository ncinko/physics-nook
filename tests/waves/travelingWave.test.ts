import assert from 'node:assert/strict';
import test from 'node:test';

import {
  changeWave,
  compressionCenters,
  displacementAt,
  startWave,
  waveSpeed,
  type Direction,
} from '../../src/lib/waves/travelingWave.ts';

const settings = { amplitude: 0.7, wavelength: 2.6, frequency: 1.05 };
const directions: Direction[] = [1, -1];
const close = (actual: number, expected: number, tolerance: number, message?: string) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} ${actual} vs ${expected}`);

test('the pattern moves at wavelength times frequency, in the chosen direction', () => {
  for (const direction of directions) {
    const events = startWave(settings, direction);
    const dt = 0.13;
    for (let x = 1; x < 9; x += 0.37) {
      const moved = x + direction * waveSpeed(settings) * dt;
      close(displacementAt(events, moved, 2 + dt), displacementAt(events, x, 2), 1e-9);
    }
  }
});

test('the wave repeats after one wavelength and one period, and reaches its amplitude', () => {
  const events = startWave(settings, 1);
  close(displacementAt(events, 3, 1), displacementAt(events, 3 + settings.wavelength, 1), 1e-9);
  close(displacementAt(events, 3, 1), displacementAt(events, 3, 1 + 1 / settings.frequency), 1e-9);
  const samples = Array.from({ length: 2000 }, (_, i) => displacementAt(events, i / 200, 1));
  close(Math.max(...samples), settings.amplitude, 1e-3);
});

test('compressions sit where the particles are closest together', () => {
  for (const direction of directions) {
    const events = startWave(settings, direction);
    for (const time of [0, 0.31, 1.7]) {
      const centers = compressionCenters(events, time).filter(({ x }) => x > 1 && x < 9);
      assert.ok(centers.length >= 3);
      for (const { x } of centers) {
        // Distance between neighbouring particles, near the claimed center.
        const step = 0.01;
        const gap = (at: number) =>
          step + 0.1 * (displacementAt(events, at + step / 2, time) - displacementAt(events, at - step / 2, time));
        const nearby = Array.from({ length: 201 }, (_, i) => x + (i - 100) * 0.01);
        const tightest = nearby.reduce((best, at) => (gap(at) < gap(best) ? at : best));
        close(tightest, x, 0.02, `direction ${direction}, t ${time}:`);
      }
    }
  }
});

test('a change starts at the source and leaves the far side alone at first', () => {
  const before = startWave(settings, 1);
  const after = changeWave(before, { ...settings, amplitude: 0.2 }, 1);
  const later = 1 + 5 / waveSpeed(settings);
  for (let x = 5; x < 10; x += 0.5) close(displacementAt(after, x, later), displacementAt(before, x, later), 1e-9);
  const nearSource = Array.from({ length: 300 }, (_, i) => Math.abs(displacementAt(after, i / 100, later)));
  close(Math.max(...nearSource), 0.2, 1e-3);
});
