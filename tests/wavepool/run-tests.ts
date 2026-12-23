import assert from 'node:assert/strict';
import {
  WaveSolver,
  faceDepth,
  sigmaAt,
  sourceDistance,
  wavelength,
  waveSpeed,
  type Source,
} from '../../src/lib/wavepool/solver.ts';
import { PRESETS, buildPreset, stampDisc, stampSegment } from '../../src/lib/wavepool/presets.ts';
import { clampTarget, orbitEye, pickGround } from '../../src/lib/wavepool/camera.ts';
import { launchPulse, pointSource, runFor } from './helpers.ts';

// The two long simulations are in absorber-tests.ts and double-slit-tests.ts, so
// that they can run at the same time as this file.

// --- Static helpers ---
{
  assert.equal(faceDepth(1, 1), 1);
  assert.equal(faceDepth(1, 0), 0);
  assert.equal(faceDepth(0, 0), 0);
  assert.equal(faceDepth(1, 0.5), 0.75);

  // The sponge is zero in the interior, rises smoothly, and peaks at the outer edge.
  const n = 640;
  const a = 96;
  assert.equal(sigmaAt(n / 2, n / 2, n, a), 0);
  assert.equal(sigmaAt(a, n / 2, n, a), 0);
  assert.ok(sigmaAt(a / 2, n / 2, n, a) > 0);
  assert.ok(sigmaAt(a / 2, n / 2, n, a) < sigmaAt(a / 4, n / 2, n, a));
  assert.ok(Math.abs(sigmaAt(0, n / 2, n, a) - 13.8 / a) < 1e-12);

  assert.equal(waveSpeed(1), 1);
  assert.equal(waveSpeed(0.25), 0.5);
  assert.equal(wavelength(0.05), 20);
  // Surface tension shortens the wavelength at fixed frequency... no: raises phase speed,
  // so the wavelength at fixed frequency gets longer.
  assert.ok(wavelength(0.05, 1, 0.08) > wavelength(0.05, 1, 0));

  const line: Source = { ...pointSource(10, 10, 0.05), half: 5, angle: 0 };
  assert.equal(sourceDistance(line, 13, 10), 0);
  assert.equal(sourceDistance(line, 20, 10), 5);
  assert.equal(sourceDistance(line, 10, 14), 4);
}

// --- Camera ---
{
  const view = { yaw: 0.4, pitch: 0.9, distance: 300, targetX: 320, targetY: 320 };
  const eye = orbitEye(view);
  assert.ok(eye.z > 0);
  // Picking the screen centre returns the orbit target.
  const hit = pickGround(view, 0, 0, 1);
  assert.ok(hit && Math.abs(hit.x - 320) < 1e-6 && Math.abs(hit.y - 320) < 1e-6);
  // Sky does not hit the ground.
  assert.equal(pickGround({ ...view, pitch: 0.2 }, 0, 0.99, 1.6), null);
  // The target can never leave the interior, so the absorber is never reachable.
  const clamped = clampTarget(10_000, -10_000, 640, 96);
  assert.equal(clamped.x, 640 - 96);
  assert.equal(clamped.y, 96);
}

// --- Wavelength from frequency: a point source radiates lambda = c / f ---
{
  const solver = new WaveSolver({ n: 256, absorber: 64 });
  const freq = 0.05;
  const cx = 128;
  const source = pointSource(cx, cx, freq);
  runFor(solver, 200, [source]);
  // Zero up-crossings of h along +x give one wavelength apart.
  const row = Math.floor(cx);
  const crossings: number[] = [];
  for (let i = cx + 8; i < cx + 56; i += 1) {
    const a = solver.h[row * 256 + i]!;
    const b = solver.h[row * 256 + i + 1]!;
    if (a < 0 && b >= 0) crossings.push(i + -a / (b - a));
  }
  assert.ok(crossings.length >= 2, `found ${crossings.length} crossings`);
  const measured = crossings[1]! - crossings[0]!;
  assert.ok(Math.abs(measured - 20) < 0.6, `lambda was ${measured}, expected 20`);
}

// --- Speed scales as sqrt(depth) (refraction comes from this) ---
{
  const solver = new WaveSolver({ n: 200, absorber: 0 });
  solver.d.fill(0.25);
  launchPulse(solver, 50, 4);
  runFor(solver, 100);
  const row = 100;
  let peakAt = 0;
  let peak = -1;
  for (let i = 0; i < 200; i += 1) {
    const v = solver.h[row * 200 + i]!;
    if (v > peak) {
      peak = v;
      peakAt = i + 0.5;
    }
  }
  assert.ok(Math.abs(peakAt - (50 + 0.5 * 100)) < 2, `pulse at ${peakAt}, expected ~100`);
  assert.ok(peak > 0.9, `pulse amplitude ${peak}`);
}

// --- Closed box: bounded, and energy does not blow up (with and without dispersion) ---
for (const beta of [0, 0.08]) {
  const solver = new WaveSolver({ n: 128, absorber: 0, beta });
  solver.addBump(64, 64, 1, 4);
  const e0 = solver.energy();
  let maxH = 0;
  runFor(solver, 1000);
  for (const v of solver.h) maxH = Math.max(maxH, Math.abs(v));
  const e1 = solver.energy();
  assert.ok(Number.isFinite(e1) && maxH < 1, `beta ${beta}: maxH ${maxH}`);
  assert.ok(e1 < e0 * 1.05, `beta ${beta}: energy ${e0} -> ${e1}`);
  assert.ok(e1 > e0 * 0.3, `beta ${beta}: energy collapsed ${e0} -> ${e1}`);
}

// --- A solid wall reflects with the same sign and passes nothing ---
{
  const n = 200;
  const solver = new WaveSolver({ n, absorber: 0 });
  for (let j = 0; j < n; j += 1) for (let i = 140; i < 144; i += 1) solver.d[j * n + i] = 0;
  launchPulse(solver, 80, 5);
  runFor(solver, 40); // pulse reaches the wall around t = 60
  runFor(solver, 80);
  const row = 100;
  let reflected = 0;
  let transmitted = 0;
  for (let i = 0; i < 130; i += 1) reflected = Math.max(reflected, solver.h[row * n + i]!);
  for (let i = 146; i < n; i += 1) transmitted = Math.max(transmitted, Math.abs(solver.h[row * n + i]!));
  assert.ok(reflected > 0.93, `reflected amplitude ${reflected}`);
  assert.ok(transmitted < 1e-3, `transmitted ${transmitted}`);
}

// --- Presets and brushes ---
{
  const n = 640;
  for (const preset of PRESETS) {
    const built = buildPreset(preset.id, n, 96);
    assert.equal(built.depth.length, n * n);
    assert.ok(built.sources.length <= 8 && (preset.id === 'open' ? built.sources.length === 0 : built.sources.length >= 1), preset.id);
    // Nothing is built inside the absorber.
    for (let j = 0; j < n; j += 1) {
      for (let i = 0; i < n; i += 1) {
        if (Math.min(i, j, n - 1 - i, n - 1 - j) < 96) {
          assert.equal(built.depth[j * n + i], 1, `${preset.id} touches the absorber at ${i},${j}`);
        }
      }
    }
    for (const s of built.sources) {
      assert.ok(s.x > 96 && s.x < n - 96 && s.y > 96 && s.y < n - 96, preset.id);
    }
  }

  const depth = new Float32Array(100 * 100).fill(1);
  stampDisc(depth, 100, 50, 50, 5, 'wall', 0);
  assert.equal(depth[50 * 100 + 50], 0);
  assert.equal(depth[50 * 100 + 60], 1);
  stampDisc(depth, 100, 50, 50, 5, 'erase', 0);
  assert.equal(depth[50 * 100 + 50], 1);
  stampSegment(depth, 100, 10, 10, 40, 10, 2, 'wall', 0);
  assert.equal(depth[10 * 100 + 25], 0);
  stampDisc(depth, 100, 50, 50, 8, 'shoal', 0.3);
  assert.ok(Math.abs(depth[50 * 100 + 50]! - 0.3) < 1e-6);
  assert.ok(depth[50 * 100 + 57]! > 0.3 && depth[50 * 100 + 57]! <= 1);
  // Shoal painting never turns a wall back into water.
  stampDisc(depth, 100, 50, 50, 5, 'wall', 0);
  stampDisc(depth, 100, 50, 50, 8, 'shoal', 0.3);
  assert.equal(depth[50 * 100 + 50], 0);
}

console.log('wavepool: all tests passed');
