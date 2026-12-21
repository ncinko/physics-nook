/**
 * From raw analog measurement blobs to sensor-lab samples. DOM-free.
 *
 * The blob layout is described at `decodeAnalogPayload`. Each sensor's own
 * memory record says how its voltage becomes units; see `vernier/sensorRecord.ts`.
 * Analog blobs carry no timestamp. The packet's one-byte counter numbers them,
 * and each row is one measurement period after the last.
 */

import { ANALOG_PORTS, type NgioAnalogBlob } from '../vernier/ngioPackets.ts';
import {
  DEFAULT_SENSOR_CONTEXT,
  findSensor,
  isForceSensor,
} from '../vernier/sensorIds.ts';
import { NGIO_VOLTS_PER_COUNT, analogSensorName, type SensorRecord } from '../vernier/sensorRecord.ts';
import type { SensorChannel, SensorSample } from './types.ts';

export const analogChannelId = (port: number): string => `ch${port}`;

/** Names and quantities by the unit a record declares. */
const QUANTITIES: Record<string, string> = {
  N: 'Force',
  lb: 'Force',
  mT: 'Magnetic field',
  G: 'Magnetic field',
  V: 'Voltage',
};

/** How one sensor is shown and converted, with or without a readable record. */
const describeAnalog = (port: number, sensorId: number, record: SensorRecord | null) => {
  const name = analogSensorName(sensorId, record);
  const table = isForceSensor(sensorId) ? findSensor(sensorId) : null;
  const unit = record?.scales[0].unit ?? table?.unit ?? 'V';
  const channel: SensorChannel = {
    id: analogChannelId(port),
    name: `${name} (CH ${port})`,
    unit,
    quantity: QUANTITIES[unit] ?? name,
    ...(record ? { scales: record.scales } : {}),
  };
  const convert = (raw: number): number => {
    if (record) return record.scales[0].a + record.scales[0].b * raw * NGIO_VOLTS_PER_COUNT;
    return table ? table.toPhysical(raw, DEFAULT_SENSOR_CONTEXT) : raw * NGIO_VOLTS_PER_COUNT;
  };
  return { channel, convert };
};

export const createAnalogDecoder = (
  sensorIds: Record<number, number>,
  records: Record<number, SensorRecord | null>,
  periodSeconds: number,
) => {
  const ports = ANALOG_PORTS.flatMap((port) =>
    sensorIds[port]
      ? [{ port, ...describeAnalog(port, sensorIds[port], records[port] ?? null) }]
      : [],
  );

  let lastCounter: number | null = null;
  let index = 0;

  return {
    channels: ports.map((entry) => entry.channel),

    push: (blob: NgioAnalogBlob): SensorSample[] => {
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
            ports.map(({ port, channel, convert }) => {
              const raw = row[blob.channels.indexOf(port)];
              return [channel.id, raw === undefined ? Number.NaN : convert(raw)];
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
