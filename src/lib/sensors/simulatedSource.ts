/**
 * A made-up LabQuest for trying the lab without hardware. DOM-free apart from
 * timers.
 *
 * Two channels are reported, shaped like what a student would meet:
 *   - Force: a quiet baseline with a half-sine bump (a cart bumping the sensor)
 *     every three seconds.
 *   - Position: a slow sinusoid, like a hand moving a cart back and forth.
 * The guided lab asks for a scene instead, which has position only: see
 * `scenePosition`.
 * Timers drive it rather than requestAnimationFrame so it keeps running in a
 * background tab, as a real stream would.
 */

import {
  createEmitter,
  type SensorSource,
  type SensorSourceStatus,
  type SimulatedScene,
} from './source.ts';
import { IDLE_PERIOD_S } from './rates.ts';
import type { SensorChannel, SensorSample } from './types.ts';

export const SIMULATED_CHANNELS: SensorChannel[] = [
  { id: 'sim-force', name: 'Simulated Force', unit: 'N', quantity: 'Force' },
  { id: 'sim-position', name: 'Simulated Position', unit: 'm', quantity: 'Position' },
];

/** A scene is about motion, so it has only the Motion Detector. */
const SCENE_CHANNELS = SIMULATED_CHANNELS.filter(({ quantity }) => quantity === 'Position');

export const BUMP_PERIOD_S = 3;
export const BUMP_WIDTH_S = 0.3;
export const BUMP_PEAK_N = 8;

/** Deterministic part of the signal, separate from noise so tests can pin it. */
export const simulatedSignal = (t: number): { force: number; position: number } => {
  const phase = t % BUMP_PERIOD_S;
  const force =
    phase < BUMP_WIDTH_S ? BUMP_PEAK_N * Math.sin((Math.PI * phase) / BUMP_WIDTH_S) : 0;
  return { force, position: 1 + 0.5 * Math.sin(2 * Math.PI * 0.4 * t) };
};

/** Half the width of the noise, in metres: about what a Motion Detector has. */
export const SCENE_NOISE_M = 0.001;

/** The walk, in seconds from Collect: still, away, still, and back. */
export const WALK = { near: 1, far: 2.5, away: 2, awayEnd: 5, back: 7, backEnd: 10 };
/** Seconds to reach walking speed, and to stop. */
const WALK_EASE_S = 0.4;

/** The cart: at rest until the release, then constant acceleration up to the stop. */
export const CART = { start: 0.2, release: 1, acceleration: 0.8, end: 1.4 };

/** Fraction of a move that is done: steady speed, with a smooth start and stop. */
const moved = (elapsed: number, duration: number): number => {
  const s = Math.min(duration, Math.max(0, elapsed));
  const cruise = duration - WALK_EASE_S;
  if (s < WALK_EASE_S) return s ** 2 / (2 * WALK_EASE_S * cruise);
  if (s > cruise) return 1 - (duration - s) ** 2 / (2 * WALK_EASE_S * cruise);
  return (s - WALK_EASE_S / 2) / cruise;
};

/** Distance from the detector. `since` is the time since Collect, or null between runs. */
export const scenePosition = (scene: SimulatedScene, t: number, since: number | null): number => {
  if (scene === 'check') return 0.75 + 0.25 * Math.sin((2 * Math.PI * t) / 4);
  if (scene === 'walk') {
    const time = since ?? 0;
    const out = moved(time - WALK.away, WALK.awayEnd - WALK.away) - moved(time - WALK.back, WALK.backEnd - WALK.back);
    return WALK.near + (WALK.far - WALK.near) * out;
  }
  const rolling = scene === 'cart' ? Math.max(0, (since ?? 0) - CART.release) : 0;
  return Math.min(CART.end, CART.start + 0.5 * CART.acceleration * rolling ** 2);
};

export const createSimulatedSource = (): SensorSource => {
  const samples = createEmitter<SensorSample>();
  const statuses = createEmitter<SensorSourceStatus>();
  const channelEvents = createEmitter<SensorChannel[]>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let connected = false;
  let origin = 0;
  let period = 0;
  let scene: SimulatedScene | null = null;
  /** When the current run was started; null between runs. */
  let collectedAt: number | null = null;
  const channels = () => (scene ? SCENE_CHANNELS : SIMULATED_CHANNELS);
  const now = () => (performance.now() - origin) / 1000;

  const clear = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };

  const run = (periodSeconds: number) => {
    clear();
    period = periodSeconds;
    timer = setInterval(
      () => {
        const t = now();
        if (scene) {
          const position = scenePosition(scene, t, collectedAt === null ? null : t - collectedAt);
          samples.emit({ t, channels: { 'sim-position': position + (Math.random() - 0.5) * 2 * SCENE_NOISE_M } });
          return;
        }
        const { force, position } = simulatedSignal(t);
        samples.emit({
          t,
          channels: {
            'sim-force': force + (Math.random() - 0.5) * 0.06,
            'sim-position': position + (Math.random() - 0.5) * 0.004,
          },
        });
      },
      Math.max(5, periodSeconds * 1000),
    );
  };

  return {
    id: 'simulated',
    label: 'Simulated sensors',
    isReal: false,
    channels: () => (connected ? channels() : []),

    connect: async () => {
      connected = true;
      statuses.emit({ kind: 'ready', message: 'Simulated sensors' });
      channelEvents.emit(channels());
    },

    start: async (periodSeconds) => {
      origin = performance.now();
      collectedAt = null;
      run(periodSeconds);
      statuses.emit({ kind: 'streaming', message: 'Streaming simulated data' });
    },

    // The clock keeps going across a change of rate.
    collect: async (periodSeconds) => {
      const next = periodSeconds ?? IDLE_PERIOD_S;
      if (timer !== null && next !== period) run(next);
      collectedAt = periodSeconds === null ? null : now();
    },

    setScene: (next) => {
      const before = channels();
      scene = next;
      if (connected && channels() !== before) channelEvents.emit(channels());
    },

    stop: async () => {
      clear();
      if (connected) statuses.emit({ kind: 'ready', message: 'Stopped' });
    },

    disconnect: async () => {
      clear();
      connected = false;
      statuses.emit({ kind: 'idle', message: 'Disconnected' });
    },

    subscribe: samples.subscribe,
    subscribeChannels: channelEvents.subscribe,
    onStatus: statuses.subscribe,
  };
};
