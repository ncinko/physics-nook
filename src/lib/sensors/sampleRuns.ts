/** Runs that stand in for a student's own in the guided lab. DOM-free. */
import { createRng } from '../shared/rng.ts';
import { SCENE_NOISE_M, scenePosition } from './simulatedSource.ts';
import type { SensorChannel, SensorRun } from './types.ts';

export type RecordedMotion = 'walk' | 'cart';

/** Seconds that each run lasts, as the recording settings write it. */
export const RUN_SECONDS: Record<RecordedMotion, '10' | '5'> = { walk: '10', cart: '5' };

const DETECTOR: SensorChannel = { id: 'dig1', name: 'Motion Detector (DIG 1)', unit: 'm', quantity: 'Position' };
const RATE_HZ = 20;

/** The same readings every time. `channel` is the connected sensor, so that the graphs keep showing it. */
export const sampleRun = (motion: RecordedMotion, channel: SensorChannel = DETECTOR, createdAt = 0): SensorRun => {
  const rng = createRng(motion === 'walk' ? 1638 : 1609);
  const t = Array.from({ length: Number(RUN_SECONDS[motion]) * RATE_HZ + 1 }, (_, i) => i / RATE_HZ);
  return {
    id: `sample-${motion}`,
    label: `Sample run (${motion})`,
    createdAt,
    channels: [channel],
    t,
    values: [t.map((time) => scenePosition(motion, time, time) + SCENE_NOISE_M * rng.range(-1, 1))],
  };
};
