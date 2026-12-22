// A traveling sine wave whose source can change its settings partway through.
//
// The source sits just outside the visible stretch of medium. Each change starts a
// new `WaveEvent`, and every point keeps following the event whose signal has
// reached it, so a change spreads outward from the source at the wave speed.

export const DOMAIN_LENGTH = 10;

const SOURCE_OFFSET = 0.8;
const MAX_WAVE_EVENTS = 120;

/** +1 travels toward larger x, -1 toward smaller x. */
export type Direction = 1 | -1;

export interface WaveSettings {
  /** m */
  amplitude: number;
  /** m */
  wavelength: number;
  /** Hz */
  frequency: number;
}

export interface WaveEvent extends WaveSettings {
  direction: Direction;
  startTime: number;
  startPhase: number;
}

export const waveSpeed = ({ wavelength, frequency }: WaveSettings) => wavelength * frequency;

const sourceX = (direction: Direction) => (direction === 1 ? -SOURCE_OFFSET : DOMAIN_LENGTH + SOURCE_OFFSET);

const sourcePhase = (event: WaveEvent, time: number) =>
  event.startPhase - event.direction * 2 * Math.PI * event.frequency * (time - event.startTime);

/** A wave that already fills the medium at t = 0. */
export const startWave = (settings: WaveSettings, direction: Direction): WaveEvent[] => [
  {
    ...settings,
    direction,
    startTime: -(DOMAIN_LENGTH + SOURCE_OFFSET) / waveSpeed(settings),
    startPhase: 0,
  },
];

/** Changes the source at `time` without a jump in its phase. */
export const changeWave = (events: WaveEvent[], settings: WaveSettings, time: number): WaveEvent[] => {
  const current = events[events.length - 1]!;
  return [
    ...events,
    { ...settings, direction: current.direction, startTime: time, startPhase: sourcePhase(current, time) },
  ].slice(-MAX_WAVE_EVENTS);
};

const activeEventAt = (events: WaveEvent[], x: number, time: number) => {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!;
    const emittedAt = time - Math.abs(x - sourceX(event.direction)) / waveSpeed(event);
    const endTime = events[index + 1]?.startTime ?? Infinity;
    if (emittedAt >= event.startTime && emittedAt < endTime) return { event, emittedAt };
  }
  return null;
};

/** Displacement in metres of the piece of medium whose rest position is x. */
export const displacementAt = (events: WaveEvent[], x: number, time: number) => {
  const active = activeEventAt(events, x, time);
  return active ? active.event.amplitude * Math.sin(sourcePhase(active.event, active.emittedAt)) : 0;
};

/**
 * Where a longitudinal wave squeezes the medium most. The particles are closest
 * where displacement falls fastest with x, which is where it passes through zero
 * and not where it peaks.
 */
export const compressionCenters = (events: WaveEvent[], time: number) => {
  const compressedPhase = Math.PI;
  return events.flatMap((event) => {
    const { wavelength, direction, startPhase, startTime } = event;
    const first =
      sourceX(direction) +
      direction * waveSpeed(event) * (time - startTime) +
      ((compressedPhase - startPhase) / (2 * Math.PI)) * wavelength;
    const from = Math.ceil((-SOURCE_OFFSET - first) / wavelength);
    const to = Math.floor((DOMAIN_LENGTH + SOURCE_OFFSET - first) / wavelength);
    return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({ x: first + (from + i) * wavelength, wavelength }))
      .filter(({ x }) => activeEventAt(events, x, time)?.event === event);
  });
};
