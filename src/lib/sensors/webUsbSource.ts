/**
 * A LabQuest as a sensor-lab source, over WebUSB.
 *
 * Sensors may be swapped while it runs: the ports are polled, and a change
 * restarts the session, which announces the new channels.
 */

import { ANALOG_PORTS } from '../vernier/ngioPackets.ts';
import { createNgioUsbTransport } from '../vernier/sources/ngioUsbTransport.ts';
import { createAnalogDecoder, type AnalogDecoder } from './analogDecoder.ts';
import { createDigitalDecoder, hasPeriodicSensor, type DigitalDecoder } from './digitalDecoder.ts';
import { createMixedMerger, type MixedMerger } from './mixedMerger.ts';
import { formatDiagnostics } from '../vernier/diagnostics.ts';
import { wantedPeriod } from './rates.ts';
import { createEmitter, type SensorSource, type SensorSourceStatus } from './source.ts';
import type { SensorChannel, SensorSample } from './types.ts';

const hasAnalog = (activeChannels: readonly number[]): boolean =>
  activeChannels.some((channel) => ANALOG_PORTS.includes(channel));

const ID_POLL_MS = 200;
const RESTART_SETTLE_MS = 500;

export const createWebUsbSensorSource = (): SensorSource => {
  const samples = createEmitter<SensorSample>();
  const channelEvents = createEmitter<SensorChannel[]>();
  let channels: SensorChannel[] = [];
  let decoder: DigitalDecoder | null = null;
  let analogDecoder: AnalogDecoder | null = null;
  let merger: MixedMerger | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let periodSeconds = 0.05;
  /** The period of the run being collected; null while idling. */
  let collecting: number | null = null;
  /** What a Motion Detector's presence does to the idle rate. */
  let hasMotion = false;
  /** Callers of `collect` waiting for the stream to come back. */
  let waiting: (() => void)[] = [];
  let streaming = false;
  /** True from noticing a swapped sensor until the new session streams. */
  let restarting = false;
  let closed = false;
  /** Asks, one port per tick, what is plugged in. */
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
  const settle = () => {
    waiting.forEach((resolve) => resolve());
    waiting = [];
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
      restarting = false;
      stopHeartbeat();
      stopIdPoll();

      hasMotion = hasPeriodicSensor(session.channelSensorIds);
      const wanted = wantedPeriod(collecting, hasMotion);
      if (session.activeChannels.length > 0 && wanted !== session.periodSeconds) {
        // Not at the right rate yet: change it, and announce the stream that results.
        streaming = false;
        queueMicrotask(() => void transport.setPeriod(wanted));
        return;
      }
      periodSeconds = session.periodSeconds;
      streaming = true;
      // After the channels are announced, below, so a caller sees the new stream.
      queueMicrotask(settle);

      idPoll = setInterval(() => transport.poll(), ID_POLL_MS);
      const analog = hasAnalog(session.activeChannels);
      const digital = session.activeChannels.some((channel) => !ANALOG_PORTS.includes(channel));
      analogDecoder = analog
        ? createAnalogDecoder(session.channelSensorIds, session.channelRecords, periodSeconds)
        : null;
      decoder = digital ? createDigitalDecoder(session.channelSensorIds) : null;
      merger = analog && decoder ? createMixedMerger(decoder.channels) : null;
      channels = [...(analogDecoder?.channels ?? []), ...(decoder?.channels ?? [])];
      channelEvents.emit(channels);

      // Analog readings keep the time; only a purely digital session needs more.
      if (analog || !decoder) return;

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
      if (session.changed) {
        void restart();
        return;
      }
      result.analog.forEach((blob) => {
        analogDecoder?.push(blob).forEach((sample) => {
          const row = merger ? merger.pushAnalog(sample) : sample;
          if (row) samples.emit(row);
        });
      });
      if (!decoder) return;
      if (wallOrigin === null && result.edges.length > 0) wallOrigin = performance.now();
      result.edges.forEach((edge) => {
        const sample = decoder?.push(edge);
        if (!sample) return;
        if (merger) merger.pushDigital(sample);
        else samples.emit(sample);
      });
    },
  });

  const restart = async () => {
    if (restarting) return;
    restarting = true;
    streaming = false;
    stopHeartbeat();
    stopIdPoll();
    await transport.stop();
    // Let the stop settle, and a plug seat, before asking again.
    await new Promise((resolve) => setTimeout(resolve, RESTART_SETTLE_MS));
    if (!closed) await transport.start({ periodSeconds });
  };

  return {
    id: 'webusb',
    report: () => formatDiagnostics(transport.diagnostics()),
    struggled: () => transport.diagnostics().notes.some((note) => note.startsWith('No reply to INIT')),

    collect: async (period) => {
      collecting = period;
      const wanted = wantedPeriod(collecting, hasMotion);
      if (!streaming || wanted === periodSeconds) return;
      streaming = false;
      const done = new Promise<void>((resolve) => waiting.push(resolve));
      await transport.setPeriod(wanted);
      await done;
    },

    label: 'LabQuest over USB',
    isReal: true,
    channels: () => channels,
    connect: transport.connect,

    start: async (period) => {
      periodSeconds = period;
      await transport.start({ periodSeconds: period });
    },

    stop: async () => {
      streaming = false;
      settle();
      stopHeartbeat();
      stopIdPoll();
      await transport.stop();
    },

    disconnect: async () => {
      closed = true;
      streaming = false;
      settle();
      stopHeartbeat();
      stopIdPoll();
      await transport.disconnect();
      decoder = null;
      analogDecoder = null;
      merger = null;
      channels = [];
      samples.clear();
      channelEvents.clear();
    },

    subscribe: samples.subscribe,
    subscribeChannels: channelEvents.subscribe,
    onStatus: (listener: (status: SensorSourceStatus) => void) =>
      transport.onStatus((status) => {
        // A restart for a swapped sensor is not a new connection to the page.
        if (status.kind === 'error') {
          restarting = false;
          streaming = false;
          settle();
        }
        if (restarting && status.kind !== 'streaming') return;
        listener({ kind: status.kind, message: status.message });
      }),
  };
};
