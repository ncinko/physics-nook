/**
 * Known-weight calibration for the Force Plate. DOM-free.
 *
 * Zero removes whatever the empty plate reads; this gain then corrects the
 * slope, so it is applied after the zero offset. The solving is the same as for
 * the Motion Detector (`vernier/calibration.ts`).
 */

import { computeScale, isUsableScale, NEUTRAL_SCALE } from '../vernier/calibration.ts';

export const FORCE_GAIN_STORAGE_KEY = 'physics-nook-force-plate-gain-v1';
export const STANDARD_GRAVITY = 9.80665;

/**
 * Lightest weight worth calibrating against. One step of the converter is about
 * 1.2 N on this range, so a light load gives a poor slope.
 */
export const MIN_CALIBRATION_MASS_KG = 5;

export type ForceCalibrationResult =
  | { ok: true; gain: number }
  | { ok: false; message: string };

/**
 * `measuredNewtons` is the zeroed reading as shown, with `currentGain` already
 * applied, and `massKg` is what is actually on the plate.
 */
export const calibrateForce = (
  measuredNewtons: number,
  massKg: number,
  currentGain: number = NEUTRAL_SCALE,
): ForceCalibrationResult => {
  if (!Number.isFinite(massKg) || massKg < MIN_CALIBRATION_MASS_KG) {
    return { ok: false, message: `Enter a mass of at least ${MIN_CALIBRATION_MASS_KG} kg.` };
  }
  const trueNewtons = massKg * STANDARD_GRAVITY;
  // Far from the expected reading means the plate is empty or was zeroed loaded.
  const ratio = (measuredNewtons / currentGain) / trueNewtons;
  if (!(ratio > 0.5 && ratio < 2)) {
    return {
      ok: false,
      message: 'The reading is far from that mass. Zero the empty plate, then put the weight on it.',
    };
  }
  return { ok: true, gain: computeScale(measuredNewtons, trueNewtons, currentGain).scale };
};

export const readStoredGain = (raw: string | null): number => {
  const parsed = raw === null ? Number.NaN : Number.parseFloat(raw);
  return isUsableScale(parsed) ? parsed : NEUTRAL_SCALE;
};
