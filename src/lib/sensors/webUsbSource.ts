/**
 * A LabQuest's digital ports as a sensor-lab source, over WebUSB.
 *
 * Motion Detectors and Photogates on DIG 1 and DIG 2, in any mix. The device
 * work is `vernier/sources/ngioUsbTransport.ts`; turning edges into samples is
 * `digitalDecoder.ts`. What is left here is wiring and one timer.
 *
 * Analog ports (CH 1, CH 2) are not read: there is no decoder for them yet.
 */

import { createNgioUsbTransport } from '../vernier/sources/ngioUsbTransport.ts';
import { createDigitalDecoder, hasPeriodicSensor, type DigitalDecoder } from './digitalDecoder.ts';
import { createEmitter, type SensorSource, type SensorSourceStatus } from './source.ts';
import type { SensorChannel, SensorSample } from './types.ts';

export const createWebUsbSensorSource = (): SensorSource => {
  const samples = createEmitter<SensorSample>();
  const channelEvents = createEmitter<SensorChannel[]>();
  let channels: SensorChannel[] = [];
  let decoder: DigitalDecoder | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let periodSeconds = 0.05;
  /** Host time of the first device edge, i.e. device time zero. */
  let wallOrigin: number | null = null;

  const stopHeartbeat = () => {
    if (heartbeat !== null) clearInterval(heartbeat);
    heartbeat = null;
  };

  const transport = createNgioUsbTransport({
    profile: 'digital',
    // Only a Motion Detector pings on a fixed period. Gates sending nothing
    // are waiting, not stalled.
    streamingWatchdog: (session) => hasPeriodicSensor(session.channelSensorIds),
    sourceLabel: 'LabQuest digital ports over USB (WebUSB)',

    // A (re)start re-zeroes the device clock, so a new decoder starts a new timeline.
    onStreamStart: (session) => {
      stopHeartbeat();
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

    onStreaming: (result) => {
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
      await transport.stop();
    },

    disconnect: async () => {
      stopHeartbeat();
      await transport.disconnect();
      decoder = null;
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
