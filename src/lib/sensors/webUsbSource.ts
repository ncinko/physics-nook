/**
 * A LabQuest as a sensor-lab source, over WebUSB.
 *
 * Motion Detectors and Photogates on DIG 1 and DIG 2, in any mix, or Force
 * Plates on CH 1 and CH 2. The device work is `vernier/sources/ngioUsbTransport.ts`;
 * turning edges into samples is `digitalDecoder.ts`, and analog readings
 * `analogDecoder.ts`. What is left here is wiring and one timer.
 */

import { NGIO_CHANNEL_ID } from '../vernier/ngioPackets.ts';
import { createNgioUsbTransport } from '../vernier/sources/ngioUsbTransport.ts';
import { createAnalogDecoder, type AnalogDecoder } from './analogDecoder.ts';
import { createDigitalDecoder, hasPeriodicSensor, type DigitalDecoder } from './digitalDecoder.ts';
import { createEmitter, type SensorSource, type SensorSourceStatus } from './source.ts';
import type { SensorChannel, SensorSample } from './types.ts';

const hasAnalog = (activeChannels: readonly number[]): boolean =>
  activeChannels.some(
    (channel) => channel === NGIO_CHANNEL_ID.ANALOG1 || channel === NGIO_CHANNEL_ID.ANALOG2,
  );

const ID_POLL_MS = 400;

export const createWebUsbSensorSource = (): SensorSource => {
  const samples = createEmitter<SensorSample>();
  const channelEvents = createEmitter<SensorChannel[]>();
  let channels: SensorChannel[] = [];
  let decoder: DigitalDecoder | null = null;
  let analogDecoder: AnalogDecoder | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let periodSeconds = 0.05;
  /** Checks, one channel per tick, that analog sensors are still plugged in. */
  let idPoll: ReturnType<typeof setInterval> | null = null;
  /** Host time of the first device edge, i.e. device time zero. */
  let wallOrigin: number | null = null;

  const stopHeartbeat = () => {
    if (heartbeat !== null) clearInterval(heartbeat);
    heartbeat = null;
  };
  const stopIdPoll = () => {
    if (idPoll !== null) clearInterval(idPoll);
    idPoll = null;
  };

  const transport = createNgioUsbTransport({
    profile: 'lab',
    // A Motion Detector and an analog sensor report on a fixed period. Gates
    // sending nothing are waiting, not stalled.
    streamingWatchdog: (session) =>
      hasAnalog(session.activeChannels) ||
      hasPeriodicSensor(session.channelSensorIds),
    sourceLabel: 'LabQuest over USB (WebUSB)',

    // A (re)start re-zeroes the device clock, so a new decoder starts a new timeline.
    onStreamStart: (session) => {
      stopHeartbeat();
      stopIdPoll();
      if (hasAnalog(session.activeChannels)) {
        decoder = null;
        analogDecoder = createAnalogDecoder(session.channelSensorIds, periodSeconds);
        channels = analogDecoder.channels;
        channelEvents.emit(channels);
        idPoll = setInterval(() => transport.poll(), ID_POLL_MS);
        return;
      }
      analogDecoder = null;
      decoder = createDigitalDecoder(session.channelSensorIds);
      channels = decoder.channels;
      channelEvents.emit(channels);

      wallOrigin = null;
      if (!hasPeriodicSensor(session.channelSensorIds)) {
        // Gates alone produce samples only when a beam changes. Fill the quiet
        // between edges from the host clock so a timed run ends and the live
        // graph keeps scrolling. The fill is anchored to the first device edge
        // and trails by one period, so it never stamps a real edge later than
        // it happened: a real edge is always at or after the last fill.
        const active = decoder;
        const lag = Math.max(20, periodSeconds * 1000);
        heartbeat = setInterval(() => {
          if (wallOrigin === null) return;
          const held = active.hold((performance.now() - wallOrigin - lag) / 1000);
          if (held) samples.emit(held);
        }, lag);
      }
    },

    onStreaming: (result, session) => {
      result.analog.forEach((blob) => {
        analogDecoder?.push(blob, session.unplugged).forEach((sample) => samples.emit(sample));
      });
      if (!decoder) return;
      if (wallOrigin === null && result.edges.length > 0) wallOrigin = performance.now();
      result.edges.forEach((edge) => {
        const sample = decoder?.push(edge);
        if (sample) samples.emit(sample);
      });
    },
  });

  return {
    id: 'webusb',
    label: 'LabQuest over USB',
    isReal: true,
    channels: () => channels,
    connect: transport.connect,

    start: async (period) => {
      periodSeconds = period;
      await transport.start({ periodSeconds: period });
    },

    stop: async () => {
      stopHeartbeat();
      stopIdPoll();
      await transport.stop();
    },

    disconnect: async () => {
      stopHeartbeat();
      stopIdPoll();
      await transport.disconnect();
      decoder = null;
      analogDecoder = null;
      channels = [];
      samples.clear();
      channelEvents.clear();
    },

    subscribe: samples.subscribe,
    subscribeChannels: channelEvents.subscribe,
    onStatus: (listener: (status: SensorSourceStatus) => void) =>
      transport.onStatus((status) => listener({ kind: status.kind, message: status.message })),
  };
};
