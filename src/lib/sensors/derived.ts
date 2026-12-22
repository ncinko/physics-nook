/** Quantities worked out from a sensor's readings rather than measured. DOM-free. */

import type { SensorChannel } from './types.ts';

const SUFFIX = ':velocity';
/** Half-width of the fit, as the motion games use. */
const HALF_WINDOW_S = 0.25;

export const isDerived = (id: string): boolean => id.endsWith(SUFFIX);
/** The sensor channel a channel comes from; itself if it is measured. */
export const baseId = (id: string): string => (isDerived(id) ? id.slice(0, -SUFFIX.length) : id);

/** The measured channels, followed by a velocity for each position among them. */
export const withDerived = (channels: readonly SensorChannel[]): SensorChannel[] => [
  ...channels,
  ...channels
    .filter((channel) => channel.quantity === 'Position' && channel.unit === 'm')
    .map((channel) => ({
      id: `${channel.id}${SUFFIX}`,
      name: channel.name.replace(/Motion Detector|Position/, 'Velocity'),
      unit: 'm/s',
      quantity: 'Velocity',
    })),
];

/**
 * Velocity at each sample: the slope of a least-squares line through the
 * readings within a quarter second, and always through the neighbouring samples
 * so that slow sampling still gives an answer. NaN where the position is, or
 * where there is nothing to compare it with.
 */
export const velocity = (t: readonly number[], x: readonly number[]): number[] => {
  let first = 0;
  return t.map((time, i) => {
    while (first < i - 1 && time - t[first] > HALF_WINDOW_S) first += 1;
    if (!Number.isFinite(x[i])) return Number.NaN;
    let n = 0;
    let st = 0;
    let sx = 0;
    let stt = 0;
    let stx = 0;
    for (let j = first; j < t.length && (j <= i + 1 || t[j] - time <= HALF_WINDOW_S); j += 1) {
      if (!Number.isFinite(x[j])) continue;
      const dt = t[j] - time;
      n += 1;
      st += dt;
      sx += x[j];
      stt += dt * dt;
      stx += dt * x[j];
    }
    const spread = n * stt - st * st;
    return n >= 2 && spread > 0 ? (n * stx - st * sx) / spread : Number.NaN;
  });
};
