/**
 * From raw digital-port edges to sensor-lab samples. DOM-free.
 *
 * The two digital ports can each hold a different sensor, and they speak
 * differently: a Motion Detector reports a ping edge and an echo edge per
 * reading, a Photogate reports a bare edge whenever its beam changes. This
 * pairs the sonar edges into distances and turns gate edges into a 0/1
 * "blocked" signal, all against one clock, so the lab sees ordinary samples.
 *
 * Every sample carries a value for every channel (the last known one), because
 * the lab keeps one time array and one value array per channel and they must
 * stay the same length. A channel with nothing trustworthy to say — a sonar
 * echo outside the detector's range — is NaN rather than a held or invented
 * number, so a dropout shows as a gap.
 */

import { NGIO_CHANNEL_ID, NGIO_EDGE_TICK_SECONDS, type NgioEdgeEvent } from '../vernier/ngioPackets.ts';
import { createBeamTracker } from '../vernier/photogateTiming.ts';
import {
  DEFAULT_SENSOR_CONTEXT,
  findSensor,
  isMotionSensor,
  isPhotogateSensor,
  isPlausibleDistance,
  type SensorContext,
} from '../vernier/sensorIds.ts';
import type { SensorChannel, SensorSample } from './types.ts';

const DIGITAL_PORTS = [NGIO_CHANNEL_ID.DIGITAL1, NGIO_CHANNEL_ID.DIGITAL2] as const;

export const digitalChannelId = (port: number): string =>
  port === NGIO_CHANNEL_ID.DIGITAL2 ? 'dig2' : 'dig1';

const portName = (port: number): string => (port === NGIO_CHANNEL_ID.DIGITAL2 ? 'DIG 2' : 'DIG 1');

/** The lab channels a set of identified sensors provides, in port order. */
export const digitalChannels = (sensorIds: Record<number, number>): SensorChannel[] =>
  DIGITAL_PORTS.flatMap((port): SensorChannel[] => {
    const sensorId = sensorIds[port];
    if (!sensorId) return [];
    const id = digitalChannelId(port);
    if (isMotionSensor(sensorId)) {
      return [{ id, name: `Motion Detector (${portName(port)})`, unit: 'm', quantity: 'Position' }];
    }
    if (isPhotogateSensor(sensorId)) {
      return [{ id, name: `Photogate (${portName(port)})`, unit: 'blocked = 1', quantity: 'Beam' }];
    }
    return [];
  });

/** True when at least one sensor pings on a fixed period (so silence is a fault). */
export const hasPeriodicSensor = (sensorIds: Record<number, number>): boolean =>
  DIGITAL_PORTS.some((port) => isMotionSensor(sensorIds[port] ?? 0));

export const createDigitalDecoder = (
  sensorIds: Record<number, number>,
  context: SensorContext = DEFAULT_SENSOR_CONTEXT,
) => {
  const channels = digitalChannels(sensorIds);
  const values: Record<string, number> = Object.fromEntries(
    channels.map((channel) => [channel.id, Number.NaN]),
  );
  const beam = createBeamTracker();
  const pings = new Map<number, { ticks: number; t: number }>();

  // Edges arrive in time order, but the 32-bit counter wraps about every 859 s:
  // a signed 32-bit difference is right across the wrap and across a small
  // out-of-order step alike.
  let lastTicks: number | null = null;
  let seconds = 0;
  let lastT = 0;

  const clock = (ticks: number): number => {
    if (lastTicks !== null) seconds += ((ticks - lastTicks) | 0) * NGIO_EDGE_TICK_SECONDS;
    lastTicks = ticks >>> 0;
    return seconds;
  };

  // Sample times never go backwards, whichever order the pieces were measured in.
  const emit = (t: number): SensorSample => {
    lastT = Math.max(lastT, t);
    return { t: lastT, channels: { ...values } };
  };

  return {
    channels,

    /** Feeds one edge; returns the sample it completes, or null if it completes none. */
    push: (edge: NgioEdgeEvent): SensorSample | null => {
      const t = clock(edge.ticks);
      const sensorId = sensorIds[edge.channel];
      if (!sensorId) return null;
      const id = digitalChannelId(edge.channel);

      if (isPhotogateSensor(sensorId)) {
        values[id] = beam(edge) ? 1 : 0;
        return emit(t);
      }

      if (isMotionSensor(sensorId)) {
        if (edge.edge === 0) {
          pings.set(edge.channel, { ticks: edge.ticks, t });
          return null;
        }
        const ping = pings.get(edge.channel);
        if (edge.edge !== 1 || !ping) return null;
        pings.delete(edge.channel);
        // A ping with no echo is replaced by the next ping above; pairing
        // across two pulses would invent a reading.
        const sensor = findSensor(sensorId);
        const meters = sensor ? sensor.toPhysical((edge.ticks - ping.ticks) >>> 0, context) : Number.NaN;
        values[id] = isPlausibleDistance(meters) ? meters : Number.NaN;
        return emit(ping.t);
      }

      return null;
    },

    /**
     * A sample at `t` with the last known values, for sessions with no sensor
     * that reports on its own period. Without it a run of idle photogates would
     * have no samples, and a timed recording would never reach its end.
     */
    hold: (t: number): SensorSample | null =>
      Object.values(values).some(Number.isFinite) ? emit(t) : null,

    lastTime: () => lastT,
  };
};

export type DigitalDecoder = ReturnType<typeof createDigitalDecoder>;
