import assert from 'node:assert/strict';
import { DT, WaveSolver, wavelength, type Source } from '../../src/lib/wavepool/solver.ts';
import { pointSource, runFor } from './helpers.ts';

// --- Double slit: fringes land where the path difference is a whole number of wavelengths ---
{
  const n = 384;
  const solver = new WaveSolver({ n, absorber: 96 });
  const wallX = 150;
  const slitGap = 48; // centre-to-centre
  const slitWidth = 8;
  const cy = n / 2;
  for (let j = 0; j < n; j += 1) {
    const dist = Math.abs(j + 0.5 - cy);
    const inSlit = Math.abs(dist - slitGap / 2) < slitWidth / 2;
    if (inSlit) continue;
    for (let i = wallX; i < wallX + 4; i += 1) solver.d[j * n + i] = 0;
  }
  const freq = 0.1;
  const lambda = wavelength(freq);
  const source: Source = { ...pointSource(100, cy, freq), half: 80, angle: Math.PI / 2 };
  runFor(solver, 190, [source]);
  const screenX = 200;
  const intensity = new Float64Array(n);
  const period = 1 / freq;
  const samples = Math.round((3 * period) / DT);
  for (let s = 0; s < samples; s += 1) {
    solver.step([source]);
    for (let j = 0; j < n; j += 1) {
      const v = solver.h[j * n + screenX]!;
      intensity[j] = intensity[j]! + v * v;
    }
  }
  const lo = cy - 45;
  const hi = cy + 45;
  const peaks: number[] = [];
  for (let j = Math.ceil(lo); j <= hi; j += 1) {
    const v = intensity[j]!;
    if (v > intensity[j - 1]! && v >= intensity[j + 1]! && v > intensity[j - 2]! && v >= intensity[j + 2]!) peaks.push(j);
  }
  assert.ok(peaks.length >= 4, `expected several fringes, found ${peaks.length}: ${peaks.join(',')}`);
  // Bright fringes sit where the two path lengths differ by a whole number of wavelengths.
  // (Exact geometry, not the far-field lambda L / d, because the screen is close.)
  const slitX = wallX + 2; // middle of the 4-cell wall
  const L = screenX - slitX;
  const pathDiff = (y: number): number => Math.hypot(L, y - slitGap / 2) - Math.hypot(L, y + slitGap / 2);
  for (const m of [1, 2]) {
    let lo2 = 0;
    let hi2 = 60;
    for (let it = 0; it < 50; it += 1) {
      const mid2 = (lo2 + hi2) / 2;
      if (-pathDiff(mid2) < m * lambda) lo2 = mid2;
      else hi2 = mid2;
    }
    const predicted = lo2;
    for (const sign of [1, -1]) {
      const nearest = peaks.reduce((a, b) => (Math.abs(a - cy - sign * predicted) < Math.abs(b - cy - sign * predicted) ? a : b));
      assert.ok(
        Math.abs(nearest - cy - sign * predicted) <= 3,
        `order ${sign * m} fringe at ${nearest - cy}, predicted ${sign * predicted}`,
      );
    }
  }
  // And the far-field rule of thumb lambda * L / d is the right order of magnitude.
  const rough = (lambda * L) / slitGap;
  const firstOrder = Math.abs(peaks.filter((p) => p > cy + 2)[0]! - cy);
  assert.ok(firstOrder > 0.7 * rough && firstOrder < 1.5 * rough, `first order ${firstOrder} vs ${rough}`);
  // The central maximum is on the axis (symmetry).
  const central = peaks.reduce((a, b) => (intensity[a]! > intensity[b]! ? a : b));
  assert.ok(Math.abs(central - cy) <= 2, `central fringe at ${central}`);
}

console.log('wavepool double slit: all tests passed');
