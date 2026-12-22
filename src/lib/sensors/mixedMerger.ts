/**
 * One row per period from the analog and digital streams together. DOM-free.
 *
 * With both kinds plugged in, the LabQuest sends each period's analog reading
 * and then, about 20 ms later, that period's digital edges. So an analog sample
 * is held until the next one arrives, and goes out with whatever the digital
 * ports reported in between.
 */

import type { SensorChannel, SensorSample } from './types.ts';

export const createMixedMerger = (digital: readonly SensorChannel[]) => {
  let values: Record<string, number> = Object.fromEntries(
    digital.map((channel) => [channel.id, Number.NaN]),
  );
  let held: SensorSample | null = null;

  return {
    /** Returns the previous analog sample, now complete, if there was one. */
    pushAnalog: (sample: SensorSample): SensorSample | null => {
      const done = held ? { t: held.t, channels: { ...held.channels, ...values } } : null;
      held = sample;
      return done;
    },
    pushDigital: (sample: SensorSample): void => {
      values = sample.channels;
    },
  };
};

export type MixedMerger = ReturnType<typeof createMixedMerger>;
