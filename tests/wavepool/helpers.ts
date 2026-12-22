import { DT, WaveSolver, type Source } from '../../src/lib/wavepool/solver.ts';

export const pointSource = (x: number, y: number, freq: number, amp = 1): Source => ({
  x,
  y,
  freq,
  amp,
  phase: 0,
  half: 0,
  angle: 0,
});

/** Right-going Gaussian pulse of unit height, uniform in y. */
export function launchPulse(solver: WaveSolver, x0: number, width: number): void {
  const { n } = solver;
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const c = j * n + i;
      const depth = solver.d[c]!;
      if (depth <= 0) continue;
      const speed = Math.sqrt(depth);
      solver.h[c] = Math.exp(-(((i + 0.5 - x0) / width) ** 2));
      // u = h / c for a right-going linear wave, evaluated on the face.
      solver.ux[c] = Math.exp(-(((i + 1 + 0.25 * speed - x0) / width) ** 2)) / speed;
    }
  }
}

export function runFor(solver: WaveSolver, duration: number, sources: Source[] = []): void {
  const steps = Math.round(duration / DT);
  for (let s = 0; s < steps; s += 1) solver.step(sources);
}
