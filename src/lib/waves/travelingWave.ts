// A traveling sine wave whose source can change its settings partway through.
//
// The medium sets the wave speed. The source sets the amplitude and frequency, and
// the wavelength follows. The source sits just outside the visible stretch of
// medium. Each change starts a new `WaveEvent`, and every point keeps following the
// event whose signal has reached it, so a change spreads outward at the wave speed.

export const DOMAIN_LENGTH = 10;

const SOURCE_OFFSET = 0.8;
const MAX_WAVE_EVENTS = 120;

/** +1 travels toward larger x, -1 toward smaller x. */
export type Direction = 1 | -1;

export interface SourceSettings {
  /** m */
  amplitude: number;
  /** Hz */
  frequency: number;
}

export interface WaveSettings extends SourceSettings {
  /** m/s, a property of the medium */
  speed: number;
}

export interface WaveEvent extends WaveSettings {
  direction: Direction;
  startTime: number;
  startPhase: number;
}

export const wavelengthOf = ({ speed, frequency }: WaveSettings) => speed / frequency;

const sourceX = (direction: Direction) => (direction === 1 ? -SOURCE_OFFSET : DOMAIN_LENGTH + SOURCE_OFFSET);

const sourcePhase = (event: WaveEvent, time: number) =>
  event.startPhase - event.direction * 2 * Math.PI * event.frequency * (time - event.startTime);

/** A wave that already fills the medium at t = 0. A new medium needs a new wave. */
export const startWave = (settings: WaveSettings, direction: Direction): WaveEvent[] => [
  { ...settings, direction, startTime: 0, startPhase: 0 },
];

/** Changes the source at `time` without a jump in its phase. The medium stays the same. */
export const changeSource = (events: WaveEvent[], source: SourceSettings, time: number): WaveEvent[] => {
  const current = events[events.length - 1]!;
  const { amplitude, frequency } = source;
  return [
    ...events,
    { ...current, amplitude, frequency, startTime: time, startPhase: sourcePhase(current, time) },
  ].slice(-MAX_WAVE_EVENTS);
};

/** The event whose signal is passing x, and when that signal left the source. */
const signalAt = (events: WaveEvent[], x: number, time: number) => {
  const { direction, speed } = events[0]!;
  const emittedAt = time - Math.abs(x - sourceX(direction)) / speed;
  let index = events.length - 1;
  while (index > 0 && events[index]!.startTime > emittedAt) index -= 1;
  return { event: events[index]!, emittedAt };
};

/** Displacement in metres of the piece of medium whose rest position is x. */
export const displacementAt = (events: WaveEvent[], x: number, time: number) => {
  const { event, emittedAt } = signalAt(events, x, time);
  return event.amplitude * Math.sin(sourcePhase(event, emittedAt));
};

/**
 * Where a longitudinal wave squeezes the medium most. The particles are closest
 * where displacement falls fastest with x, which is where it passes through zero
 * and not where it peaks.
 */
export const compressionCenters = (events: WaveEvent[], time: number) => {
  const compressedPhase = Math.PI;
  return events.flatMap((event) => {
    const { speed, direction, startPhase, startTime } = event;
    const wavelength = wavelengthOf(event);
    const first =
      sourceX(direction) +
      direction * speed * (time - startTime) +
      ((compressedPhase - startPhase) / (2 * Math.PI)) * wavelength;
    const from = Math.ceil((-SOURCE_OFFSET - first) / wavelength);
    const to = Math.floor((DOMAIN_LENGTH + SOURCE_OFFSET - first) / wavelength);
    return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({ x: first + (from + i) * wavelength, wavelength }))
      .filter(({ x }) => signalAt(events, x, time).event === event);
  });
};
