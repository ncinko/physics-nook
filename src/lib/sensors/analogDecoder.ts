/**
 * From raw analog measurement blobs to sensor-lab samples. DOM-free.
 *
 * Measured from a LabQuest Mini with a Force Plate on CH 1, one blob per period:
 *
 *   00 00 02 01 | lo hi
 *
 * a four-byte header, then a 16-bit little-endian reading. The third header byte
 * is taken to be the width of a reading in bytes. The meaning of the fourth has
 * not been established (channel number and reading count both fit), so it is
 * not relied on. Only one analog channel has ever been captured.
 *
 * Analog blobs carry no timestamp. The packet's one-byte counter numbers them,
 * and each reading is one measurement period after the last.
 */

import { NGIO_CHANNEL_ID, type NgioAnalogBlob } from '../vernier/ngioPackets.ts';
import { DEFAULT_SENSOR_CONTEXT, findSensor } from '../vernier/sensorIds.ts';
import type { SensorChannel, SensorSample } from './types.ts';

export const analogChannelId = (port: number): string =>
  port === NGIO_CHANNEL_ID.ANALOG2 ? 'ch2' : 'ch1';

export const createAnalogDecoder = (port: number, sensorId: number, periodSeconds: number) => {
  const sensor = findSensor(sensorId);
  const id = analogChannelId(port);
  const channels: SensorChannel[] = sensor
    ? [
        {
          id,
          name: `${sensor.name} (${port === NGIO_CHANNEL_ID.ANALOG2 ? 'CH 2' : 'CH 1'})`,
          unit: sensor.unit,
          quantity: 'Force',
        },
      ]
    : [];

  let lastCounter: number | null = null;
  let index = 0;

  return {
    channels,

    push: (blob: NgioAnalogBlob): SensorSample[] => {
      if (!sensor) return [];
      // Blobs that went missing still took their time. The counter wraps at 256.
      if (lastCounter !== null) {
        const skipped = ((blob.counter - lastCounter + 256) % 256) - 1;
        if (skipped > 0) index += skipped * blob.readings.length;
      }
      lastCounter = blob.counter;

      return blob.readings.map((raw) => {
        const sample = {
          t: index * periodSeconds,
          channels: { [id]: sensor.toPhysical(raw, DEFAULT_SENSOR_CONTEXT) },
        };
        index += 1;
        return sample;
      });
    },
  };
};

export type AnalogDecoder = ReturnType<typeof createAnalogDecoder>;
