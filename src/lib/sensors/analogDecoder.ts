/**
 * From raw analog measurement blobs to sensor-lab samples. DOM-free.
 *
 * Measured from a LabQuest Mini with Force Plates, one blob per period; the
 * layout is described at `decodeAnalogPayload`. Analog blobs carry no
 * timestamp. The packet's one-byte counter numbers them, and each row is one
 * measurement period after the last.
 */

import { NGIO_CHANNEL_ID, type NgioAnalogBlob } from '../vernier/ngioPackets.ts';
import { DEFAULT_SENSOR_CONTEXT, findSensor } from '../vernier/sensorIds.ts';
import type { SensorChannel, SensorSample } from './types.ts';

export const analogChannelId = (port: number): string =>
  port === NGIO_CHANNEL_ID.ANALOG2 ? 'ch2' : 'ch1';

export const createAnalogDecoder = (
  sensorIds: Record<number, number>,
  periodSeconds: number,
) => {
  const ports = [NGIO_CHANNEL_ID.ANALOG1, NGIO_CHANNEL_ID.ANALOG2].flatMap((port) => {
    const sensor = findSensor(sensorIds[port] ?? 0);
    return sensor?.kind === 'analog' ? [{ port, sensor, id: analogChannelId(port) }] : [];
  });
  const channels: SensorChannel[] = ports.map(({ port, sensor, id }) => ({
    id,
    name: `${sensor.name} (CH ${port})`,
    unit: sensor.unit,
    quantity: 'Force',
  }));

  let lastCounter: number | null = null;
  let index = 0;

  return {
    channels,

    /** `unplugged` channels read NaN: an empty port floats rather than reading zero. */
    push: (blob: NgioAnalogBlob, unplugged: readonly number[] = []): SensorSample[] => {
      // Blobs that went missing still took their time. The counter wraps at 256.
      if (lastCounter !== null) {
        const skipped = ((blob.counter - lastCounter + 256) % 256) - 1;
        if (skipped > 0) index += skipped * blob.rows.length;
      }
      lastCounter = blob.counter;

      return blob.rows.map((row) => {
        const sample = {
          t: index * periodSeconds,
          channels: Object.fromEntries(
            ports.map(({ port, sensor, id }) => {
              const raw = row[blob.channels.indexOf(port)];
              return [
                id,
                raw === undefined || unplugged.includes(port)
                  ? Number.NaN
                  : sensor.toPhysical(raw, DEFAULT_SENSOR_CONTEXT),
              ];
            }),
          ),
        };
        index += 1;
        return sample;
      });
    },
  };
};

export type AnalogDecoder = ReturnType<typeof createAnalogDecoder>;
