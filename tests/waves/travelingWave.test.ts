import assert from 'node:assert/strict';
import test from 'node:test';

import {
  changeSource,
  compressionCenters,
  displacementAt,
  startWave,
  wavelengthOf,
  type Direction,
} from '../../src/lib/waves/travelingWave.ts';

const settings = { amplitude: 0.7, frequency: 1.2, speed: 3 };
const directions: Direction[] = [1, -1];
const close = (actual: number, expected: number, tolerance: number, message?: string) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ''} ${actual} vs ${expected}`);

test('the pattern moves at the speed of the medium, in the chosen direction', () => {
  for (const direction of directions) {
    const events = startWave(settings, direction);
    const dt = 0.13;
    for (let x = 1; x < 9; x += 0.37) {
      const moved = x + direction * settings.speed * dt;
      close(displacementAt(events, moved, 2 + dt), displacementAt(events, x, 2), 1e-9);
    }
  }
});

test('the wave repeats after one wavelength and one period, and reaches its amplitude', () => {
  const events = startWave(settings, 1);
  close(displacementAt(events, 3, 1), displacementAt(events, 3 + wavelengthOf(settings), 1), 1e-9);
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
  const after = changeSource(before, { ...settings, amplitude: 0.2 }, 1);
  const later = 1 + 5 / settings.speed;
  for (let x = 5; x < 10; x += 0.5) close(displacementAt(after, x, later), displacementAt(before, x, later), 1e-9);
  const nearSource = Array.from({ length: 300 }, (_, i) => Math.abs(displacementAt(after, i / 100, later)));
  close(Math.max(...nearSource), 0.2, 1e-3);
});

test('a new frequency changes the wavelength, not the speed, and leaves no gap', () => {
  for (const direction of directions) {
    const before = startWave(settings, direction);
    for (const frequency of [0.6, 1.6]) {
      const after = changeSource(before, { ...settings, frequency }, 1);
      const wavelength = wavelengthOf(after[1]!);
      close(wavelength * frequency, settings.speed, 1e-9);

      // The new wave has traveled 6 m from the source, 0.8 m outside the domain.
      const time = 1 + 6 / settings.speed;
      const front = direction === 1 ? 5.2 : 4.8;
      const behind = front - direction * 0.3;
      const ahead = front + direction * 0.3;
      if (wavelength < 4) close(displacementAt(after, behind, time), displacementAt(after, behind - direction * wavelength, time), 1e-9);
      close(displacementAt(after, ahead, time), displacementAt(before, ahead, time), 1e-9);
      close(displacementAt(after, front - 1e-6, time), displacementAt(after, front + 1e-6, time), 1e-4);

      // Every neighbouring pair of points stays close: no jump, and no flat stretch.
      const steepest = (2 * Math.PI * settings.amplitude) / Math.min(wavelength, wavelengthOf(settings));
      for (let x = 0; x < 10; x += 0.05) {
        const step = Math.abs(displacementAt(after, x + 0.05, time) - displacementAt(after, x, time));
        assert.ok(step <= steepest * 0.05 + 1e-9, `jump at ${x}`);
      }
      const longest = Math.max(wavelength, wavelengthOf(settings));
      for (let x = 0; x < 10 - longest; x += 0.5) {
        const samples = Array.from({ length: 200 }, (_, i) => displacementAt(after, x + (i / 200) * longest, time));
        assert.ok(Math.max(...samples) - Math.min(...samples) > settings.amplitude, `flat near ${x}`);
      }
    }
  }
});
