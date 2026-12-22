import assert from 'node:assert/strict';
import { WaveSolver } from '../../src/lib/wavepool/solver.ts';
import { runFor } from './helpers.ts';

// --- The outer absorber: a splash leaves without bouncing back ---
// The energy still in the pool after every wave has had time to reach the margin is
// the reflected energy. (Long waves are the hard case for a sponge, so test a broad bump.)
for (const radius of [3, 12]) {
  const n = 384;
  const solver = new WaveSolver({ n, absorber: 96 });
  solver.addBump(n / 2, n / 2, 1, radius);
  const e0 = solver.energy();
  runFor(solver, 480);
  const remaining = solver.energy() / e0;
  assert.ok(remaining < 0.002, `bump radius ${radius}: ${(remaining * 100).toFixed(3)}% of the energy is still in the pool`);
}

console.log('wavepool absorber: all tests passed');
