/**
 * The adapter every sensor-lab data source implements. DOM-free.
 *
 * The lab never learns whether samples come from a LabQuest or from the
 * simulated source: both deliver `SensorSample`s on the channels they report.
 * A hardware source announces its channels after the interface has identified
 * what is plugged in, so `subscribeChannels` fires once per (re)detection.
 */

import { createEmitter } from '../vernier/sources/types.ts';
import type { SensorChannel, SensorSample } from './types.ts';

export type SensorSourceId = 'simulated' | 'webusb';

export type SensorStatusKind = 'unsupported' | 'idle' | 'connecting' | 'ready' | 'streaming' | 'error';

export interface SensorSourceStatus {
  kind: SensorStatusKind;
  message: string;
}

/**
 * What the simulated position sensor sees in the guided lab. `check` moves back
 * and forth and `hold` stays still. `walk` and `cart` wait at their start, and
 * move once a run is collected.
 */
export type SimulatedScene = 'check' | 'hold' | 'walk' | 'cart';

export interface SensorSource {
  readonly id: SensorSourceId;
  readonly label: string;
  readonly isReal: boolean;
  channels: () => SensorChannel[];
  connect: () => Promise<void>;
  start: (periodSeconds: number) => Promise<void>;
  /**
   * Sample every `periodSeconds` for a run, or go back to idling with null.
   * Resolves once the stream is running at the new rate.
   */
  collect: (periodSeconds: number | null) => Promise<void>;
  /** Chooses the simulated motion; null goes back to the usual signal. Only the simulated source has it. */
  setScene?: (scene: SimulatedScene | null) => void;
  /** A transcript of the connection, for working out why it failed. */
  report?: () => string;
  /** True when connecting took retries, so the transcript is worth having. */
  struggled?: () => boolean;
  stop: () => Promise<void>;
  disconnect: () => Promise<void>;
  subscribe: (listener: (sample: SensorSample) => void) => () => void;
  subscribeChannels: (listener: (channels: SensorChannel[]) => void) => () => void;
  onStatus: (listener: (status: SensorSourceStatus) => void) => () => void;
}

export { createEmitter };
