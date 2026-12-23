import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  buildFrequencyTicks,
  buildRowBinPlan,
  buildSpectrogramRamp,
  rampColorAt,
  sampleRow,
} from '../../lib/waves/spectrogram';
import { Button, ControlBar, Segmented, Slider, Toggle } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { cssColorToRgb, getCssColor, onThemeChange } from '../shared/themeColors';
import { usePlotWidth } from '../shared/usePlotWidth';

type Envelope = {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
};

type VoiceStatus = 'held' | 'release';
type EnvelopeHandle = 'attack' | 'decay' | 'sustain' | 'release';
type SpectrogramScale = 'log' | 'linear';

type NoteKey = {
  id: string;
  label: string;
  midi: number;
  frequency: number;
  isBlack: boolean;
  whiteIndex: number;
};

type SynthVoice = {
  noteId: string;
  label: string;
  frequency: number;
  oscillators: OscillatorNode[];
  gain: GainNode;
  vibratoOscillator: OscillatorNode;
  vibratoGain: GainNode;
  status: VoiceStatus;
  releaseTimer: number | null;
};

type AudioGraph = {
  context: AudioContext;
  masterGain: GainNode;
  toneFilter: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  analyser: AnalyserNode;
};

type Preset = {
  key: string;
  label: string;
  detail: string;
  harmonics: number[];
  envelope?: Envelope;
};

type CustomRecipe = {
  harmonics: number[];
  envelope: Envelope;
};

type ExtrasSettings = {
  tone: number;
  unisonSpread: number;
  vibratoDepth: number;
  vibratoRate: number;
  softLimit: boolean;
  arpeggiatorEnabled: boolean;
  arpeggiatorRate: number;
  arpeggiatorGate: number;
};

const HARMONIC_COUNT = 16;
const WAVE_SAMPLE_COUNT = 640;
const LIVE_WAVE_REFERENCE_FREQUENCY = 500;
const LIVE_WAVE_SCROLL_RATE = 1;
const LIVE_WAVE_DISPLAY_GAIN = 0.78;
const LIVE_WAVE_WINDOW_MS = 1000 / LIVE_WAVE_REFERENCE_FREQUENCY;
const DEFAULT_MASTER_VOLUME = 0.3;
const THREE_NOTE_LOUDNESS_TARGET = 1.5;
const CHORD_LOUDNESS_EXPONENT = Math.log(THREE_NOTE_LOUDNESS_TARGET) / Math.log(3);
const MAX_UNISON_SPREAD_CENTS = 16;
const MAX_VIBRATO_DEPTH_CENTS = 12;
const WHITE_KEY_HEIGHT = 150;
const BLACK_KEY_HEIGHT = 94;
const NOTE_START_MIDI = 21;
const NOTE_COUNT = 88;
const NOTE_END_MIDI = NOTE_START_MIDI + NOTE_COUNT - 1;
const KEYBOARD_ROOT_MIN_OCTAVE = 0;
const KEYBOARD_ROOT_MAX_OCTAVE = 7;
const INITIAL_KEYBOARD_ROOT_OCTAVE = 4;
const SPECTROGRAM_MIN_FREQUENCY = 80;
const SPECTROGRAM_MAX_FREQUENCY = 8000;
const SPECTROGRAM_COLUMNS = 720;
const SPECTROGRAM_ROWS = 360;
/** Columns added on each frame. */
const SPECTROGRAM_STEP = 2;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const COMPUTER_KEY_OFFSETS: Record<string, number> = {
  a: 0,
  w: 1,
  s: 2,
  e: 3,
  d: 4,
  f: 5,
  t: 6,
  g: 7,
  y: 8,
  h: 9,
  u: 10,
  j: 11,
  k: 12,
  o: 13,
  l: 14,
  p: 15,
  ';': 16,
};

const INITIAL_HARMONICS = [
  1, 0.34, 0.18, 0.1, 0.07, 0.045, 0.032, 0.024,
  0.018, 0.014, 0.011, 0.009, 0.007, 0.006, 0.005, 0.004,
];

const INITIAL_ENVELOPE: Envelope = {
  attack: 0.03,
  decay: 0.16,
  sustain: 0.66,
  release: 0.34,
};

const INITIAL_EXTRAS: ExtrasSettings = {
  tone: 1,
  unisonSpread: 0,
  vibratoDepth: 0,
  vibratoRate: 5.2,
  softLimit: false,
  arpeggiatorEnabled: false,
  arpeggiatorRate: 4,
  arpeggiatorGate: 0.56,
};

const PRESETS: Preset[] = [
  {
    key: 'sine',
    label: 'Sine',
    detail: 'One clean fundamental',
    harmonics: [1],
    envelope: { attack: 0.02, decay: 0.08, sustain: 0.78, release: 0.22 },
  },
  {
    key: 'square',
    label: 'Square-ish',
    detail: 'Odd harmonics',
    harmonics: Array.from({ length: HARMONIC_COUNT }, (_, index) =>
      index % 2 === 0 ? 1 / (index + 1) : 0,
    ),
    envelope: { attack: 0.018, decay: 0.12, sustain: 0.7, release: 0.28 },
  },
  {
    key: 'saw',
    label: 'Saw-ish',
    detail: 'Bright harmonic slope',
    harmonics: Array.from({ length: HARMONIC_COUNT }, (_, index) => 1 / (index + 1)),
    envelope: { attack: 0.014, decay: 0.11, sustain: 0.68, release: 0.24 },
  },
  {
    key: 'clarinet',
    label: 'Clarinet-ish',
    detail: 'Odd-heavy, reedy',
    harmonics: [1, 0.06, 0.58, 0.04, 0.32, 0.03, 0.18, 0.02, 0.12, 0.01, 0.08, 0.01, 0.05],
    envelope: { attack: 0.06, decay: 0.16, sustain: 0.72, release: 0.32 },
  },
  {
    key: 'bell',
    label: 'Bell-ish',
    detail: 'Glassy upper partials',
    harmonics: [0.72, 0.92, 0.42, 0.18, 0.62, 0.24, 0.08, 0.4, 0.12, 0.32, 0.05, 0.22],
    envelope: { attack: 0.006, decay: 0.58, sustain: 0.2, release: 0.82 },
  },
  {
    key: 'organ',
    label: 'Organ-ish',
    detail: 'Steady full stack',
    harmonics: [1, 0.82, 0.66, 0.54, 0.42, 0.34, 0.28, 0.22, 0.18, 0.15, 0.12, 0.1, 0.08],
    envelope: { attack: 0.025, decay: 0.04, sustain: 0.92, release: 0.18 },
  },
  {
    key: 'pad',
    label: 'Warm Pad',
    detail: 'Slow, mellow blend',
    harmonics: [1, 0.48, 0.31, 0.19, 0.12, 0.08, 0.055, 0.038, 0.027, 0.02],
    envelope: { attack: 0.48, decay: 0.28, sustain: 0.74, release: 0.9 },
  },
];

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const normalizeHarmonics = (values: number[]) =>
  Array.from({ length: HARMONIC_COUNT }, (_, index) => clamp(values[index] ?? 0, 0, 1));

const formatNumber = (value: number, digits = 2) => {
  const fixed = value.toFixed(digits);
  return fixed === '-0.00' || fixed === '-0.0' ? fixed.slice(1) : fixed;
};

const formatAxisMilliseconds = (value: number) =>
  value === 0 ? '0 ms' : `${formatNumber(value, value >= 1 ? 1 : 2)} ms`;

const getChordMixScale = (voiceCount: number) =>
  voiceCount <= 1 ? 1 : voiceCount ** (CHORD_LOUDNESS_EXPONENT - 1);

const getToneFilterFrequency = (tone: number) => 520 + tone ** 2.15 * 15480;

const getUnisonDetunes = (spread: number) =>
  spread <= 0.05 ? [0] : [-spread, 0, spread];

const configureDynamicsCompressor = (
  compressor: DynamicsCompressorNode,
  settings: ExtrasSettings,
  now: number,
) => {
  compressor.threshold.setTargetAtTime(settings.softLimit ? -18 : 0, now, 0.02);
  compressor.knee.setTargetAtTime(settings.softLimit ? 18 : 0, now, 0.02);
  compressor.ratio.setTargetAtTime(settings.softLimit ? 6 : 1, now, 0.02);
  compressor.attack.setTargetAtTime(settings.softLimit ? 0.003 : 0.001, now, 0.02);
  compressor.release.setTargetAtTime(settings.softLimit ? 0.14 : 0.08, now, 0.02);
};

const midiToFrequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

const noteLabelFromMidi = (midi: number) => {
  const name = NOTE_NAMES[midi % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${name}${octave}`;
};

const createPianoKeys = (): NoteKey[] => {
  let whiteIndex = 0;

  return Array.from({ length: NOTE_COUNT }, (_, index) => {
    const midi = NOTE_START_MIDI + index;
    const label = noteLabelFromMidi(midi);
    const isBlack = label.includes('#');
    const key: NoteKey = {
      id: label,
      label,
      midi,
      frequency: midiToFrequency(midi),
      isBlack,
      whiteIndex: isBlack ? Math.max(whiteIndex - 1, 0) : whiteIndex,
    };

    if (!isBlack) {
      whiteIndex += 1;
    }

    return key;
  });
};

const PIANO_KEYS = createPianoKeys();
const PIANO_KEY_BY_ID = new Map(PIANO_KEYS.map((key) => [key.id, key]));

const getNoteRangeLabel = (keys: NoteKey[]) => {
  if (keys.length === 0) {
    return 'Out of range';
  }

  return `${keys[0].label}-${keys[keys.length - 1].label}`;
};

const getKeyboardRangeNotes = (rootMidi: number) =>
  Object.values(COMPUTER_KEY_OFFSETS)
    .map((offset) => rootMidi + offset)
    .filter((midi) => midi >= NOTE_START_MIDI && midi <= NOTE_END_MIDI)
    .map((midi) => PIANO_KEY_BY_ID.get(noteLabelFromMidi(midi)))
    .filter((note): note is NoteKey => Boolean(note));

/** Three octaves, or one and a half where three would leave keys too narrow to tap. */
const getDisplayedPianoKeys = (rootMidi: number, narrow: boolean) => {
  const count = narrow ? 18 : 37;
  const startMidi = clamp(narrow ? rootMidi : rootMidi - 12, NOTE_START_MIDI, NOTE_END_MIDI - count + 1);

  return PIANO_KEYS.filter((key) => key.midi >= startMidi && key.midi < startMidi + count);
};

const getEffectiveHarmonics = (harmonics: number[]) => {
  const normalized = normalizeHarmonics(harmonics);
  const total = normalized.reduce((sum, amplitude) => sum + Math.abs(amplitude), 0);
  const scale = total > 0 ? Math.min(0.9 / total, 1) : 0;

  return normalized.map((amplitude) => amplitude * scale);
};

const hasAudibleHarmonics = (harmonics: number[]) =>
  harmonics.some((amplitude) => amplitude > 0.0008);

const buildPeriodicWave = (context: AudioContext, effectiveHarmonics: number[]) => {
  const real = new Float32Array(HARMONIC_COUNT + 1);
  const imag = new Float32Array(HARMONIC_COUNT + 1);

  effectiveHarmonics.forEach((amplitude, index) => {
    const harmonic = index + 1;

    imag[harmonic] = amplitude;
  });

  if (!hasAudibleHarmonics(effectiveHarmonics)) {
    imag[1] = 0.0001;
  }

  return context.createPeriodicWave(real, imag, { disableNormalization: true });
};

const sampleCompositeWave = (effectiveHarmonics: number[], sampleCount = WAVE_SAMPLE_COUNT) => {
  const samples = Array.from({ length: sampleCount + 1 }, (_, index) => {
    const u = index / sampleCount;
    return effectiveHarmonics.reduce((sum, amplitude, harmonicIndex) => {
      const harmonic = harmonicIndex + 1;
      return sum + amplitude * Math.sin(Math.PI * 2 * harmonic * u);
    }, 0);
  });
  const max = samples.reduce((largest, sample) => Math.max(largest, Math.abs(sample)), 0);

  return max > 0 ? samples.map((sample) => sample / max) : samples;
};

const sampleLiveWave = ({
  activeFrequencies,
  effectiveHarmonics,
  time,
}: {
  activeFrequencies: number[];
  effectiveHarmonics: number[];
  time: number;
}) => {
  if (activeFrequencies.length === 0) {
    return sampleCompositeWave(effectiveHarmonics);
  }

  const scroll = time * LIVE_WAVE_SCROLL_RATE;
  const samples = Array.from({ length: WAVE_SAMPLE_COUNT + 1 }, (_, index) => {
    const u = index / WAVE_SAMPLE_COUNT;

    return activeFrequencies.reduce((voiceSum, frequency) => {
      const cyclesPerWidth = frequency / LIVE_WAVE_REFERENCE_FREQUENCY;

      return voiceSum + effectiveHarmonics.reduce((harmonicSum, amplitude, harmonicIndex) => {
        const harmonic = harmonicIndex + 1;
        const spatialCycles = harmonic * cyclesPerWidth;

        return harmonicSum + amplitude * Math.sin(Math.PI * 2 * spatialCycles * (u - scroll));
      }, 0);
    }, 0);
  });
  const chordMixScale = getChordMixScale(activeFrequencies.length);

  return samples.map((sample) => sample * chordMixScale * LIVE_WAVE_DISPLAY_GAIN);
};

const WAVE_HEIGHT = 230;
const WAVE_MARGIN = { left: 12, right: 12, top: 10, bottom: 26 };
const WAVE_BASELINE = (WAVE_MARGIN.top + WAVE_HEIGHT - WAVE_MARGIN.bottom) / 2;
const WAVE_AMPLITUDE_PX = WAVE_BASELINE - WAVE_MARGIN.top;

/** The current mixture while silent, and the scrolling signal while notes sound. */
function WaveformPlot({ samples, isSounding }: { samples: number[]; isSounding: boolean }) {
  const [plotRef, width] = usePlotWidth();
  const toX = (fraction: number) =>
    WAVE_MARGIN.left + fraction * (width - WAVE_MARGIN.left - WAVE_MARGIN.right);
  const path = samples
    .map((sample, index) => {
      const x = toX(index / Math.max(samples.length - 1, 1));
      const y = WAVE_BASELINE - sample * WAVE_AMPLITUDE_PX;
      return `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div ref={plotRef}>
      <svg
        viewBox={`0 0 ${width} ${WAVE_HEIGHT}`}
        className="block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
        role="img"
        aria-label={isSounding ? 'Live scrolling waveform' : 'One cycle of the waveform for the current harmonics'}
        fontSize="13"
      >
        {ticks.map((position) => (
          <g key={position}>
            <line
              x1={toX(position)}
              x2={toX(position)}
              y1={WAVE_MARGIN.top}
              y2={WAVE_HEIGHT - WAVE_MARGIN.bottom}
              stroke="var(--grid-line)"
              opacity="0.6"
            />
            <text
              x={toX(position)}
              y={WAVE_HEIGHT - 8}
              textAnchor={position === 0 ? 'start' : position === 1 ? 'end' : 'middle'}
              fill="var(--text-muted)"
            >
              {isSounding
                ? formatAxisMilliseconds(position * LIVE_WAVE_WINDOW_MS)
                : position === 1
                  ? '1 cycle'
                  : formatNumber(position, 2)}
            </text>
          </g>
        ))}
        <line x1={toX(0)} x2={toX(1)} y1={WAVE_BASELINE} y2={WAVE_BASELINE} stroke="var(--text-muted)" opacity="0.6" />
        <path d={path} fill="none" stroke="var(--accent-blue)" strokeWidth="3" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

const BARS = { height: 220, side: 8, top: 22, bottom: 176 };

function HarmonicBarGraph({
  harmonics,
  onChange,
}: {
  harmonics: number[];
  onChange: (index: number, value: number) => void;
}) {
  const [plotRef, width] = usePlotWidth(260, 640);
  const activeIndexRef = useRef<number | null>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const { height, side, top, bottom } = BARS;
  const slot = (width - 2 * side) / HARMONIC_COUNT;
  const barWidth = slot * 0.78;

  const updateFromPointer = (index: number, event: ReactPointerEvent<SVGSVGElement | SVGGElement>) => {
    const svg = event.currentTarget instanceof SVGSVGElement
      ? event.currentTarget
      : event.currentTarget.ownerSVGElement;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const y = ((event.clientY - rect.top) / Math.max(rect.height, 1)) * height;
    onChange(index, clamp((bottom - y) / (bottom - top), 0, 1));
  };

  const finishDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    activeIndexRef.current = null;
    setActiveIndex(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <div ref={plotRef}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full touch-none select-none rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
        role="group"
        aria-label="Harmonic amplitudes"
        fontSize="12"
        onPointerMove={(event) => {
          if (activeIndexRef.current !== null) updateFromPointer(activeIndexRef.current, event);
        }}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        {[0.5, 1].map((tick) => {
          const y = bottom - tick * (bottom - top);
          return <line key={tick} x1={side} x2={width - side} y1={y} y2={y} stroke="var(--grid-line)" opacity="0.6" />;
        })}

        {normalizeHarmonics(harmonics).map((amplitude, index) => {
          const harmonic = index + 1;
          const x = side + (index + 0.5) * slot;
          const barHeight = Math.max(amplitude * (bottom - top), 2);
          const percent = Math.round(amplitude * 100);
          const isActive = activeIndex === index;

          return (
            <g
              key={harmonic}
              role="slider"
              aria-label={`Harmonic ${harmonic} amplitude`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              aria-valuetext={`${percent} percent`}
              tabIndex={0}
              onPointerDown={(event) => {
                activeIndexRef.current = index;
                setActiveIndex(index);
                event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId);
                updateFromPointer(index, event);
              }}
              onKeyDown={(event) => {
                const next = valueAfterKey(event.key, amplitude, 0, 1);
                if (next === null) return;
                event.preventDefault();
                onChange(index, next);
              }}
              onFocus={() => setActiveIndex(index)}
              onBlur={() => setActiveIndex((current) => (current === index ? null : current))}
              className="cursor-ns-resize focus:outline-none"
            >
              <rect x={x - slot / 2} y={0} width={slot} height={height} fill="transparent" />
              <rect
                x={x - barWidth / 2}
                y={bottom - barHeight}
                width={barWidth}
                height={barHeight}
                fill={isActive ? 'var(--accent-red)' : 'var(--accent-blue)'}
              />
              <text x={x} y={bottom + 17} textAnchor="middle" fill="var(--text-muted)">
                {harmonic}
              </text>
              {isActive ? (
                <text x={x} y={bottom - barHeight - 6} textAnchor="middle" fill="var(--text-primary)" fontWeight="600">
                  {percent}
                </text>
              ) : null}
            </g>
          );
        })}

        <line x1={side} x2={width - side} y1={bottom} y2={bottom} stroke="var(--text-muted)" />
        <text x={width / 2} y={height - 8} textAnchor="middle" fill="var(--text-muted)">
          Harmonic number
        </text>
      </svg>
    </div>
  );
}

const ENVELOPE_PLOT = { height: 190, side: 18, top: 30, bottom: 164 };
const ENVELOPE_LIMITS: Record<EnvelopeHandle, [number, number]> = {
  attack: [0.005, 0.8],
  decay: [0.01, 0.9],
  sustain: [0.05, 1],
  release: [0.025, 1.2],
};
// Where each stage starts and ends, as a fraction of the plot's width.
const ENVELOPE_STAGES = { attack: [0, 0.25], decay: [0.28, 0.48], sustain: 0.72, release: [0.8, 1] } as const;

function EnvelopeEditor({
  envelope,
  onChange,
}: {
  envelope: Envelope;
  onChange: (envelope: Envelope) => void;
}) {
  const [plotRef, width] = usePlotWidth(260, 640);
  const activeHandleRef = useRef<EnvelopeHandle | null>(null);
  const [focused, setFocused] = useState<EnvelopeHandle | null>(null);
  const { height, side, top, bottom } = ENVELOPE_PLOT;
  const toX = (fraction: number) => side + fraction * (width - 2 * side);
  const stageX = (stage: 'attack' | 'decay' | 'release', seconds: number) => {
    const [from, to] = ENVELOPE_STAGES[stage];
    return toX(from + (seconds / ENVELOPE_LIMITS[stage][1]) * (to - from));
  };
  const sustainY = bottom - envelope.sustain * (bottom - top);
  const attackX = stageX('attack', envelope.attack);
  const decayX = stageX('decay', envelope.decay);
  const sustainX = toX(ENVELOPE_STAGES.sustain);
  const releaseX = stageX('release', envelope.release);

  const setValue = (key: EnvelopeHandle, value: number) => {
    const [min, max] = ENVELOPE_LIMITS[key];
    return { ...envelope, [key]: clamp(value, min, max) };
  };

  const updateHandle = (handle: EnvelopeHandle, event: ReactPointerEvent<SVGSVGElement | SVGGElement>) => {
    const svg = event.currentTarget instanceof SVGSVGElement
      ? event.currentTarget
      : event.currentTarget.ownerSVGElement;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const fraction = (((event.clientX - rect.left) / Math.max(rect.width, 1)) * width - side) / (width - 2 * side);
    const level = (bottom - ((event.clientY - rect.top) / Math.max(rect.height, 1)) * height) / (bottom - top);

    if (handle === 'sustain') {
      onChange(setValue('sustain', level));
      return;
    }

    const [from, to] = ENVELOPE_STAGES[handle];
    const next = setValue(handle, ((fraction - from) / (to - from)) * ENVELOPE_LIMITS[handle][1]);
    // The decay handle also sets the level it decays to.
    if (handle === 'decay') next.sustain = clamp(level, ...ENVELOPE_LIMITS.sustain);
    onChange(next);
  };

  const finishHandle = (event: ReactPointerEvent<SVGSVGElement>) => {
    activeHandleRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const seconds = (value: number) => `${formatNumber(value, 2)} s`;
  const handles: Array<{ key: EnvelopeHandle; x: number; y: number; name: string; value: string }> = [
    { key: 'attack', x: attackX, y: top, name: 'Attack', value: seconds(envelope.attack) },
    { key: 'decay', x: decayX, y: sustainY, name: 'Decay', value: seconds(envelope.decay) },
    { key: 'sustain', x: sustainX, y: sustainY, name: 'Sustain', value: `${Math.round(envelope.sustain * 100)}%` },
    { key: 'release', x: releaseX, y: bottom, name: 'Release', value: seconds(envelope.release) },
  ];

  return (
    <div ref={plotRef}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full touch-none select-none rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
        role="group"
        aria-label="Loudness of one note over time"
        fontSize="13"
        onPointerMove={(event) => {
          if (activeHandleRef.current) updateHandle(activeHandleRef.current, event);
        }}
        onPointerUp={finishHandle}
        onPointerCancel={finishHandle}
      >
        <line x1={side} x2={width - side} y1={bottom} y2={bottom} stroke="var(--text-muted)" opacity="0.6" />
        <path
          d={`M ${side} ${bottom} L ${attackX} ${top} L ${decayX} ${sustainY} L ${sustainX} ${sustainY} L ${releaseX} ${bottom}`}
          fill="none"
          stroke="var(--accent-blue)"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        {handles.map((handle) => {
          const [min, max] = ENVELOPE_LIMITS[handle.key];
          return (
            <g
              key={handle.key}
              role="slider"
              aria-label={handle.name}
              aria-valuemin={min}
              aria-valuemax={max}
              aria-valuenow={envelope[handle.key]}
              aria-valuetext={handle.value}
              tabIndex={0}
              onPointerDown={(event) => {
                activeHandleRef.current = handle.key;
                event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId);
                updateHandle(handle.key, event);
              }}
              onKeyDown={(event) => {
                const next = valueAfterKey(event.key, envelope[handle.key], min, max);
                if (next === null) return;
                event.preventDefault();
                onChange(setValue(handle.key, next));
              }}
              onFocus={() => setFocused(handle.key)}
              onBlur={() => setFocused((current) => (current === handle.key ? null : current))}
              className="cursor-grab focus:outline-none"
            >
              <circle cx={handle.x} cy={handle.y} r="18" fill="transparent" />
              <circle
                cx={handle.x}
                cy={handle.y}
                r="8"
                fill="var(--accent-blue)"
                stroke={focused === handle.key ? 'var(--text-primary)' : 'var(--surface-plot)'}
                strokeWidth="3"
              />
              <text x={handle.x} y={handle.y - 14} textAnchor="middle" fill="var(--text-primary)" fontWeight="600">
                {handle.name[0]}
              </text>
            </g>
          );
        })}
      </svg>
      <Readout variant="inline" className="mt-2">
        {handles.map((handle) => (
          <Readout.Value key={handle.key} label={handle.name} value={handle.value} />
        ))}
      </Readout>
    </div>
  );
}

/** Where a focused handle moves for an arrow, page, Home or End key, or null for other keys. */
function valueAfterKey(key: string, value: number, min: number, max: number) {
  const steps: Record<string, number> = {
    ArrowUp: 0.02,
    ArrowRight: 0.02,
    ArrowDown: -0.02,
    ArrowLeft: -0.02,
    PageUp: 0.1,
    PageDown: -0.1,
  };
  if (key === 'Home') return min;
  if (key === 'End') return max;
  if (!(key in steps)) return null;
  return clamp(value + steps[key]! * (max - min), min, max);
}

function isTextEditingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tagName = target.tagName.toLowerCase();
  if (target instanceof HTMLInputElement) {
    return [
      'email',
      'number',
      'password',
      'search',
      'tel',
      'text',
      'url',
    ].includes(target.type);
  }

  return tagName === 'textarea' || tagName === 'select' || target.isContentEditable;
}

export default function AdditiveSynthLab() {
  const [harmonics, setHarmonics] = useState<number[]>(() => normalizeHarmonics(INITIAL_HARMONICS));
  const [envelope, setEnvelope] = useState<Envelope>(INITIAL_ENVELOPE);
  const [extras, setExtras] = useState<ExtrasSettings>(INITIAL_EXTRAS);
  const [activePresetKey, setActivePresetKey] = useState('custom');
  const [customRecipe, setCustomRecipe] = useState<CustomRecipe>(() => ({
    harmonics: normalizeHarmonics(INITIAL_HARMONICS),
    envelope: INITIAL_ENVELOPE,
  }));
  const [activeNotes, setActiveNotes] = useState<Map<string, SynthVoice>>(() => new Map());
  const [pressedNotes, setPressedNotes] = useState<Map<string, NoteKey>>(() => new Map());
  const [keyboardRootOctave, setKeyboardRootOctave] = useState(INITIAL_KEYBOARD_ROOT_OCTAVE);
  const [spectrogramScale, setSpectrogramScale] = useState<SpectrogramScale>('log');
  const [waveTime, setWaveTime] = useState(0);
  const [pianoRef, pianoWidth] = usePlotWidth(200, 1200);
  const spectrogramCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const spectrogramRampRef = useRef<Uint8Array | null>(null);
  const graphRef = useRef<AudioGraph | null>(null);
  const activeNotesRef = useRef(activeNotes);
  const pressedNotesRef = useRef(pressedNotes);
  const pointerNotesRef = useRef<Map<number, string>>(new Map());
  const keyboardNotesRef = useRef<Map<string, string>>(new Map());
  const pendingReleaseNotesRef = useRef<Set<string>>(new Set());
  const releaseNoteRef = useRef<(noteId: string) => void>(() => {});
  const activeArpVoiceIdRef = useRef<string | null>(null);
  const arpStepRef = useRef(0);
  const arpVoiceCounterRef = useRef(0);
  const arpStepTimerRef = useRef<number | null>(null);
  const arpGateTimerRef = useRef<number | null>(null);
  const animationRef = useRef<number | null>(null);
  const waveAnimationRef = useRef<number | null>(null);
  const waveLastTimestampRef = useRef<number | null>(null);
  const harmonicsRef = useRef(harmonics);
  const envelopeRef = useRef(envelope);
  const extrasRef = useRef(extras);

  const effectiveHarmonics = useMemo(
    () => getEffectiveHarmonics(harmonics),
    [harmonics],
  );
  const compositeSamples = useMemo(
    () => sampleCompositeWave(effectiveHarmonics),
    [effectiveHarmonics],
  );
  const heldVoices = Array.from(activeNotes.values()).filter((voice) => voice.status === 'held');
  const pressedNoteList = useMemo(
    () => Array.from(pressedNotes.values()).sort((first, second) => first.midi - second.midi),
    [pressedNotes],
  );
  const activeFrequencies = useMemo(
    () => Array.from(activeNotes.values()).map((voice) => voice.frequency),
    [activeNotes],
  );
  const soundingVoices = activeNotes.size;
  const isSounding = soundingVoices > 0;
  const chordMixScale = getChordMixScale(soundingVoices);
  const keyboardRootMidi = (keyboardRootOctave + 1) * 12;
  const narrowPiano = pianoWidth < 520;
  const spectrogramTicks = useMemo(
    () =>
      buildFrequencyTicks({
        minHz: SPECTROGRAM_MIN_FREQUENCY,
        maxHz: SPECTROGRAM_MAX_FREQUENCY,
        scale: spectrogramScale,
        rows: SPECTROGRAM_ROWS,
        minRowGap: 32,
      }).filter(({ row }) => row > 12 && row < SPECTROGRAM_ROWS - 12),
    [spectrogramScale],
  );
  const computerKeyboardNotes = useMemo(() => getKeyboardRangeNotes(keyboardRootMidi), [keyboardRootMidi]);
  const displayedPianoKeys = useMemo(() => getDisplayedPianoKeys(keyboardRootMidi, narrowPiano), [keyboardRootMidi, narrowPiano]);
  const displayedWhiteKeys = useMemo(() => displayedPianoKeys.filter((key) => !key.isBlack), [displayedPianoKeys]);
  const displayedBlackKeys = useMemo(() => displayedPianoKeys.filter((key) => key.isBlack), [displayedPianoKeys]);
  const firstDisplayedWhiteIndex = displayedWhiteKeys[0]?.whiteIndex ?? 0;
  const computerKeyboardRangeLabel = useMemo(() => getNoteRangeLabel(computerKeyboardNotes), [computerKeyboardNotes]);
  const liveWaveSamples = useMemo(
    () =>
      isSounding
        ? sampleLiveWave({
            activeFrequencies,
            effectiveHarmonics,
            time: waveTime,
          })
        : compositeSamples,
    [activeFrequencies, compositeSamples, effectiveHarmonics, isSounding, waveTime],
  );
  const lowestVoice = Array.from(activeNotes.values()).reduce<SynthVoice | null>(
    (lowest, voice) => (!lowest || voice.frequency < lowest.frequency ? voice : lowest),
    null,
  );
  const heldNoteValue = extras.arpeggiatorEnabled && pressedNoteList.length
    ? pressedNoteList.map((note) => note.label).join(' ')
    : heldVoices.length
      ? heldVoices.map((voice) => voice.label).join(' ')
      : 'nothing yet';
  useEffect(() => {
    activeNotesRef.current = activeNotes;
  }, [activeNotes]);

  useEffect(() => {
    pressedNotesRef.current = pressedNotes;
  }, [pressedNotes]);

  useEffect(() => {
    harmonicsRef.current = harmonics;
  }, [harmonics]);

  useEffect(() => {
    envelopeRef.current = envelope;
  }, [envelope]);

  useEffect(() => {
    extrasRef.current = extras;

    const graph = graphRef.current;
    if (graph) {
      const now = graph.context.currentTime;
      graph.toneFilter.frequency.setTargetAtTime(getToneFilterFrequency(extras.tone), now, 0.04);
      graph.toneFilter.Q.setTargetAtTime(0.72 + (1 - extras.tone) * 0.65, now, 0.04);
      configureDynamicsCompressor(graph.compressor, extras, now);
    }

    activeNotesRef.current.forEach((voice) => {
      const graphNow = graphRef.current?.context.currentTime ?? 0;
      voice.vibratoGain.gain.setTargetAtTime(extras.vibratoDepth, graphNow, 0.04);
      voice.vibratoOscillator.frequency.setTargetAtTime(extras.vibratoRate, graphNow, 0.04);
    });
  }, [extras]);

  useEffect(() => {
    const graph = graphRef.current;
    if (graph) {
      const now = graph.context.currentTime;
      graph.masterGain.gain.setTargetAtTime(DEFAULT_MASTER_VOLUME * chordMixScale, now, 0.02);
    }
  }, [chordMixScale]);

  useEffect(() => {
    if (!isSounding) {
      if (waveAnimationRef.current !== null) {
        window.cancelAnimationFrame(waveAnimationRef.current);
        waveAnimationRef.current = null;
      }
      waveLastTimestampRef.current = null;
      return undefined;
    }

    const tick = (timestamp: number) => {
      const previous = waveLastTimestampRef.current ?? timestamp;
      const dt = clamp((timestamp - previous) / 1000, 0.001, 0.04);
      waveLastTimestampRef.current = timestamp;
      setWaveTime((current) => current + dt);
      waveAnimationRef.current = window.requestAnimationFrame(tick);
    };

    waveAnimationRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (waveAnimationRef.current !== null) {
        window.cancelAnimationFrame(waveAnimationRef.current);
        waveAnimationRef.current = null;
      }
      waveLastTimestampRef.current = null;
    };
  }, [isSounding]);

  const updateActiveNotes = useCallback((updater: (current: Map<string, SynthVoice>) => Map<string, SynthVoice>) => {
    setActiveNotes((current) => {
      const next = updater(current);
      activeNotesRef.current = next;
      return next;
    });
  }, []);

  const getAudioGraph = useCallback(async () => {
    if (typeof window === 'undefined') {
      return null;
    }

    if (!graphRef.current) {
      const audioWindow = window as Window &
        typeof globalThis & {
          webkitAudioContext?: typeof AudioContext;
        };
      const AudioContextConstructor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;

      if (!AudioContextConstructor) {
        return null;
      }

      const context = new AudioContextConstructor();
      const masterGain = context.createGain();
      const toneFilter = context.createBiquadFilter();
      const compressor = context.createDynamicsCompressor();
      const analyser = context.createAnalyser();
      const currentExtras = extrasRef.current;

      toneFilter.type = 'lowpass';
      toneFilter.frequency.setValueAtTime(getToneFilterFrequency(currentExtras.tone), context.currentTime);
      toneFilter.Q.setValueAtTime(0.72 + (1 - currentExtras.tone) * 0.65, context.currentTime);
      configureDynamicsCompressor(compressor, currentExtras, context.currentTime);
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.72;
      masterGain.gain.setValueAtTime(
        DEFAULT_MASTER_VOLUME * getChordMixScale(activeNotesRef.current.size),
        context.currentTime,
      );
      masterGain.connect(toneFilter);
      toneFilter.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(context.destination);

      graphRef.current = { context, masterGain, toneFilter, compressor, analyser };
    }

    if (graphRef.current.context.state === 'suspended') {
      await graphRef.current.context.resume().catch(() => undefined);
    }

    return graphRef.current;
  }, []);

  const createCurrentWave = useCallback((context: AudioContext) => {
    const currentEffectiveHarmonics = getEffectiveHarmonics(harmonicsRef.current);
    return buildPeriodicWave(context, currentEffectiveHarmonics);
  }, []);

  const disconnectVoice = useCallback((voice: SynthVoice) => {
    if (voice.releaseTimer !== null) {
      window.clearTimeout(voice.releaseTimer);
    }

    try {
      voice.oscillators.forEach((oscillator) => oscillator.stop());
      voice.vibratoOscillator.stop();
    } catch {
      // Oscillators can only be stopped once.
    }

    try {
      voice.oscillators.forEach((oscillator) => oscillator.disconnect());
      voice.vibratoOscillator.disconnect();
      voice.vibratoGain.disconnect();
      voice.gain.disconnect();
    } catch {
      // The node may already be disconnected by a scheduled release.
    }
  }, []);

  const startNote = useCallback(
    async (note: NoteKey, voiceId = note.id) => {
      const existing = activeNotesRef.current.get(voiceId);
      if (existing) {
        disconnectVoice(existing);
        updateActiveNotes((current) => {
          const next = new Map(current);
          next.delete(voiceId);
          return next;
        });
      }

      const currentEffectiveHarmonics = getEffectiveHarmonics(harmonicsRef.current);
      if (!hasAudibleHarmonics(currentEffectiveHarmonics)) {
        return;
      }

      const graph = await getAudioGraph();
      if (!graph || graph.context.state === 'closed') {
        return;
      }

      const { context, masterGain } = graph;
      const now = context.currentTime;
      const voiceGain = context.createGain();
      const currentExtras = extrasRef.current;
      const unisonDetunes = getUnisonDetunes(currentExtras.unisonSpread);
      const vibratoOscillator = context.createOscillator();
      const vibratoGain = context.createGain();
      const currentEnvelope = envelopeRef.current;
      const attackEnd = now + Math.max(currentEnvelope.attack, 0.002);
      const decayEnd = attackEnd + Math.max(currentEnvelope.decay, 0.001);
      const sustainLevel = clamp(currentEnvelope.sustain, 0.02, 1);
      const periodicWave = createCurrentWave(context);
      const voicePeakGain = 0.82 / unisonDetunes.length;

      vibratoOscillator.type = 'sine';
      vibratoOscillator.frequency.setValueAtTime(currentExtras.vibratoRate, now);
      vibratoGain.gain.setValueAtTime(currentExtras.vibratoDepth, now);
      vibratoOscillator.connect(vibratoGain);

      const oscillators = unisonDetunes.map((detune) => {
        const oscillator = context.createOscillator();

        oscillator.frequency.setValueAtTime(note.frequency, now);
        oscillator.detune.setValueAtTime(detune, now);
        oscillator.setPeriodicWave(periodicWave);
        vibratoGain.connect(oscillator.detune);
        oscillator.connect(voiceGain);

        return oscillator;
      });

      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.exponentialRampToValueAtTime(voicePeakGain, attackEnd);
      voiceGain.gain.exponentialRampToValueAtTime(sustainLevel * voicePeakGain, decayEnd);
      voiceGain.connect(masterGain);
      oscillators.forEach((oscillator) => oscillator.start(now));
      vibratoOscillator.start(now);

      const voice: SynthVoice = {
        noteId: voiceId,
        label: note.label,
        frequency: note.frequency,
        oscillators,
        gain: voiceGain,
        vibratoOscillator,
        vibratoGain,
        status: 'held',
        releaseTimer: null,
      };

      updateActiveNotes((current) => {
        const next = new Map(current);
        next.set(voiceId, voice);
        return next;
      });

      if (pendingReleaseNotesRef.current.has(voiceId)) {
        pendingReleaseNotesRef.current.delete(voiceId);
        window.setTimeout(() => releaseNoteRef.current(voiceId), 0);
      }
    },
    [createCurrentWave, disconnectVoice, getAudioGraph, updateActiveNotes],
  );

  const releaseNote = useCallback(
    (noteId: string) => {
      const graph = graphRef.current;
      const voice = activeNotesRef.current.get(noteId);

      if (!graph || !voice) {
        pendingReleaseNotesRef.current.add(noteId);
        return;
      }

      const now = graph.context.currentTime;
      const release = Math.max(envelopeRef.current.release, 0.025);

      if (voice.releaseTimer !== null) {
        window.clearTimeout(voice.releaseTimer);
      }

      try {
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(Math.max(voice.gain.gain.value, 0.0001), now);
        voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + release);
        voice.oscillators.forEach((oscillator) => oscillator.stop(now + release + 0.03));
        voice.vibratoOscillator.stop(now + release + 0.03);
      } catch {
        // The note may already be inside its shutdown path.
      }

      const releaseTimer = window.setTimeout(() => {
        try {
          voice.oscillators.forEach((oscillator) => oscillator.disconnect());
          voice.vibratoOscillator.disconnect();
          voice.vibratoGain.disconnect();
          voice.gain.disconnect();
        } catch {
          // The browser may have already released the node graph.
        }

        updateActiveNotes((current) => {
          if (current.get(noteId)?.oscillators[0] !== voice.oscillators[0]) {
            return current;
          }

          const next = new Map(current);
          next.delete(noteId);
          return next;
        });
      }, (release + 0.08) * 1000);

      const releasedVoice: SynthVoice = {
        ...voice,
        status: 'release',
        releaseTimer,
      };

      updateActiveNotes((current) => {
        if (current.get(noteId) !== voice) {
          return current;
        }

        const next = new Map(current);
        next.set(noteId, releasedVoice);
        return next;
      });
    },
    [updateActiveNotes],
  );

  releaseNoteRef.current = releaseNote;

  const clearArpeggiatorTimers = useCallback(() => {
    if (arpStepTimerRef.current !== null) {
      window.clearTimeout(arpStepTimerRef.current);
      arpStepTimerRef.current = null;
    }

    if (arpGateTimerRef.current !== null) {
      window.clearTimeout(arpGateTimerRef.current);
      arpGateTimerRef.current = null;
    }
  }, []);

  const releaseActiveArpVoice = useCallback(() => {
    const voiceId = activeArpVoiceIdRef.current;
    if (voiceId) {
      activeArpVoiceIdRef.current = null;
      releaseNote(voiceId);
    }
  }, [releaseNote]);

  const releaseAllNotes = useCallback(() => {
    Array.from(activeNotesRef.current.values())
      .filter((voice) => voice.status === 'held')
      .forEach((voice) => releaseNote(voice.noteId));
    clearArpeggiatorTimers();
    activeArpVoiceIdRef.current = null;
    pointerNotesRef.current.clear();
    keyboardNotesRef.current.clear();
    pressedNotesRef.current = new Map();
    setPressedNotes(new Map());
    pendingReleaseNotesRef.current.clear();
  }, [clearArpeggiatorTimers, releaseNote]);

  const registerPressedNote = useCallback((note: NoteKey) => {
    setPressedNotes((current) => {
      const next = new Map(current);
      next.set(note.id, note);
      pressedNotesRef.current = next;
      return next;
    });
  }, []);

  const unregisterPressedNote = useCallback((noteId: string) => {
    setPressedNotes((current) => {
      if (!current.has(noteId)) {
        return current;
      }

      const next = new Map(current);
      next.delete(noteId);
      pressedNotesRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    if (!extras.arpeggiatorEnabled) {
      clearArpeggiatorTimers();
      releaseActiveArpVoice();
      arpStepRef.current = 0;
      Array.from(pressedNotesRef.current.values()).forEach((note) => {
        if (!activeNotesRef.current.has(note.id)) {
          void startNote(note);
        }
      });
      return undefined;
    }

    Array.from(activeNotesRef.current.values())
      .filter((voice) => voice.status === 'held' && !voice.noteId.startsWith('arp-'))
      .forEach((voice) => releaseNote(voice.noteId));

    let cancelled = false;

    const scheduleStep = () => {
      if (cancelled) {
        return;
      }

      const sourceNotes = Array.from(pressedNotesRef.current.values())
        .sort((first, second) => first.midi - second.midi);
      const stepMs = 1000 / clamp(extrasRef.current.arpeggiatorRate, 1, 12);

      if (sourceNotes.length === 0) {
        releaseActiveArpVoice();
        arpStepTimerRef.current = window.setTimeout(scheduleStep, 90);
        return;
      }

      const note = sourceNotes[arpStepRef.current % sourceNotes.length];
      const voiceId = `arp-${note.id}-${arpVoiceCounterRef.current}`;
      const gateMs = stepMs * clamp(extrasRef.current.arpeggiatorGate, 0.12, 0.95);

      arpVoiceCounterRef.current += 1;
      arpStepRef.current += 1;
      releaseActiveArpVoice();
      activeArpVoiceIdRef.current = voiceId;
      void startNote(note, voiceId);

      if (arpGateTimerRef.current !== null) {
        window.clearTimeout(arpGateTimerRef.current);
      }
      arpGateTimerRef.current = window.setTimeout(() => {
        if (activeArpVoiceIdRef.current === voiceId) {
          releaseActiveArpVoice();
        }
      }, gateMs);

      arpStepTimerRef.current = window.setTimeout(scheduleStep, stepMs);
    };

    scheduleStep();

    return () => {
      cancelled = true;
      clearArpeggiatorTimers();
    };
  }, [
    clearArpeggiatorTimers,
    extras.arpeggiatorEnabled,
    extras.arpeggiatorGate,
    extras.arpeggiatorRate,
    releaseNote,
    releaseActiveArpVoice,
    startNote,
  ]);

  useEffect(() => {
    const finishGlobalPointer = (event: PointerEvent) => {
      const noteId = pointerNotesRef.current.get(event.pointerId);
      if (!noteId) {
        return;
      }

      pointerNotesRef.current.delete(event.pointerId);
      unregisterPressedNote(noteId);
      if (!extrasRef.current.arpeggiatorEnabled) {
        releaseNote(noteId);
      }
    };

    window.addEventListener('pointerup', finishGlobalPointer);
    window.addEventListener('pointercancel', finishGlobalPointer);

    return () => {
      window.removeEventListener('pointerup', finishGlobalPointer);
      window.removeEventListener('pointercancel', finishGlobalPointer);
    };
  }, [releaseNote, unregisterPressedNote]);

  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) {
      return;
    }

    const wave = createCurrentWave(graph.context);
    activeNotesRef.current.forEach((voice) => {
      try {
        voice.oscillators.forEach((oscillator) => oscillator.setPeriodicWave(wave));
      } catch {
        // A voice may be shutting down while the timbre changes.
      }
    });
  }, [createCurrentWave, effectiveHarmonics]);

  useEffect(() => {
    const canvas = spectrogramCanvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return undefined;

    const paintTheme = () => {
      const background = cssColorToRgb(getCssColor('--surface-plot', '#ffffff'), [255, 255, 255]);
      spectrogramRampRef.current = buildSpectrogramRamp({
        background,
        cool: cssColorToRgb(getCssColor('--accent-blue', '#3b82f6'), [59, 130, 246]),
        warm: cssColorToRgb(getCssColor('--accent-red', '#ef4444'), [239, 68, 68]),
        ink: cssColorToRgb(getCssColor('--text-primary', '#111827'), [17, 24, 39]),
      });
      context.fillStyle = `rgb(${background.join(', ')})`;
      context.fillRect(0, 0, canvas.width, canvas.height);
    };

    // A new scale or theme would not match what is already drawn, so start clean.
    paintTheme();
    return onThemeChange(paintTheme);
  }, [spectrogramScale]);

  useEffect(() => {
    const canvas = spectrogramCanvasRef.current;
    const context = canvas?.getContext('2d');
    const graph = graphRef.current;
    if (!isSounding || !canvas || !context || !graph) return undefined;

    const { analyser } = graph;
    const levels = new Uint8Array(analyser.frequencyBinCount);
    const plan = buildRowBinPlan({
      rows: SPECTROGRAM_ROWS,
      binCount: analyser.frequencyBinCount,
      sampleRate: graph.context.sampleRate,
      fftSize: analyser.fftSize,
      minHz: SPECTROGRAM_MIN_FREQUENCY,
      maxHz: SPECTROGRAM_MAX_FREQUENCY,
      scale: spectrogramScale,
    });
    const column = context.createImageData(SPECTROGRAM_STEP, SPECTROGRAM_ROWS);
    // One 32-bit number per pixel, in the browser's alpha-blue-green-red order.
    const pixels = new Uint32Array(column.data.buffer);

    const draw = () => {
      const ramp = spectrogramRampRef.current;
      if (ramp) {
        analyser.getByteFrequencyData(levels);
        for (let row = 0; row < SPECTROGRAM_ROWS; row += 1) {
          const [red, green, blue] = rampColorAt(ramp, sampleRow(levels, plan, row));
          pixels.fill(((255 << 24) | (blue << 16) | (green << 8) | red) >>> 0, row * SPECTROGRAM_STEP, (row + 1) * SPECTROGRAM_STEP);
        }
        // Move what is there to the left and add the newest moment at the right.
        context.drawImage(canvas, -SPECTROGRAM_STEP, 0);
        context.putImageData(column, SPECTROGRAM_COLUMNS - SPECTROGRAM_STEP, 0);
      }
      animationRef.current = window.requestAnimationFrame(draw);
    };
    animationRef.current = window.requestAnimationFrame(draw);

    return () => {
      if (animationRef.current !== null) {
        window.cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
    };
  }, [isSounding, spectrogramScale]);

  useEffect(() => {
    return () => {
      if (waveAnimationRef.current !== null) {
        window.cancelAnimationFrame(waveAnimationRef.current);
        waveAnimationRef.current = null;
      }
      if (animationRef.current !== null) {
        window.cancelAnimationFrame(animationRef.current);
        animationRef.current = null;
      }
      if (arpStepTimerRef.current !== null) {
        window.clearTimeout(arpStepTimerRef.current);
        arpStepTimerRef.current = null;
      }
      if (arpGateTimerRef.current !== null) {
        window.clearTimeout(arpGateTimerRef.current);
        arpGateTimerRef.current = null;
      }

      activeNotesRef.current.forEach((voice) => disconnectVoice(voice));
      activeNotesRef.current = new Map();

      const graph = graphRef.current;
      graphRef.current = null;
      if (graph && graph.context.state !== 'closed') {
        graph.context.close().catch(() => undefined);
      }
    };
  }, [disconnectVoice]);

  const saveCustomRecipe = (nextHarmonics: number[], nextEnvelope = envelopeRef.current) => {
    setActivePresetKey('custom');
    setCustomRecipe({
      harmonics: normalizeHarmonics(nextHarmonics),
      envelope: { ...nextEnvelope },
    });
  };

  const updateHarmonic = (index: number, value: number) => {
    const next = [...harmonicsRef.current];

    next[index] = clamp(value, 0, 1);
    harmonicsRef.current = next;
    setHarmonics(next);
    saveCustomRecipe(next);
  };

  const applyPreset = (preset: Preset) => {
    const nextHarmonics = normalizeHarmonics(preset.harmonics);

    setActivePresetKey(preset.key);
    harmonicsRef.current = nextHarmonics;
    setHarmonics(nextHarmonics);
    if (preset.envelope) {
      envelopeRef.current = preset.envelope;
      setEnvelope(preset.envelope);
    }
  };

  const applyCustomPreset = () => {
    const nextHarmonics = normalizeHarmonics(customRecipe.harmonics);
    const nextEnvelope = { ...customRecipe.envelope };

    setActivePresetKey('custom');
    harmonicsRef.current = nextHarmonics;
    envelopeRef.current = nextEnvelope;
    setHarmonics(nextHarmonics);
    setEnvelope(nextEnvelope);
  };

  const randomizeHarmonics = () => {
    const next = Array.from({ length: HARMONIC_COUNT }, (_, index) => {
      const falloff = 1 / (index + 1) ** 0.72;
      const shaped = Math.random() ** (index < 3 ? 0.85 : 1.7);
      return clamp(shaped * falloff * (index === 0 ? 1 : 1.25), 0, 1);
    });

    harmonicsRef.current = next;
    setHarmonics(next);
    saveCustomRecipe(next);
  };

  const resetSynth = () => {
    const nextHarmonics = normalizeHarmonics(INITIAL_HARMONICS);

    harmonicsRef.current = nextHarmonics;
    envelopeRef.current = INITIAL_ENVELOPE;
    setHarmonics(nextHarmonics);
    setEnvelope(INITIAL_ENVELOPE);
    setExtras(INITIAL_EXTRAS);
    saveCustomRecipe(nextHarmonics, INITIAL_ENVELOPE);
    setKeyboardRootOctave(INITIAL_KEYBOARD_ROOT_OCTAVE);
    releaseAllNotes();
  };

  const updateExtras = (patch: Partial<ExtrasSettings>) => {
    setExtras((current) => ({ ...current, ...patch }));
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>, note: NoteKey) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    pointerNotesRef.current.set(event.pointerId, note.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    registerPressedNote(note);
    if (!extrasRef.current.arpeggiatorEnabled) {
      void startNote(note);
    }
  };

  const finishPointer = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const noteId = pointerNotesRef.current.get(event.pointerId);
    if (!noteId) {
      return;
    }

    pointerNotesRef.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    unregisterPressedNote(noteId);
    if (!extrasRef.current.arpeggiatorEnabled) {
      releaseNote(noteId);
    }
  };

  const shiftKeyboardOctave = useCallback((direction: -1 | 1) => {
    setKeyboardRootOctave((current) => clamp(
      current + direction,
      KEYBOARD_ROOT_MIN_OCTAVE,
      KEYBOARD_ROOT_MAX_OCTAVE,
    ));
  }, []);

  const noteFromComputerKey = useCallback((key: string) => {
    const offset = COMPUTER_KEY_OFFSETS[key];

    if (typeof offset !== 'number') {
      return null;
    }

    const midi = keyboardRootMidi + offset;

    if (midi < NOTE_START_MIDI || midi > NOTE_END_MIDI) {
      return null;
    }

    return PIANO_KEY_BY_ID.get(noteLabelFromMidi(midi)) ?? null;
  }, [keyboardRootMidi]);

  const handleKeyDown = useCallback((event: KeyboardEvent) => {
    if (
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      isTextEditingTarget(event.target)
    ) {
      return;
    }

    const key = event.key.toLowerCase();

    if (key === 'z' || key === 'x') {
      event.preventDefault();
      shiftKeyboardOctave(key === 'z' ? -1 : 1);
      return;
    }

    const note = noteFromComputerKey(key);
    if (!note || keyboardNotesRef.current.has(key)) {
      return;
    }

    event.preventDefault();
    keyboardNotesRef.current.set(key, note.id);
    registerPressedNote(note);
    if (!extrasRef.current.arpeggiatorEnabled) {
      void startNote(note);
    }
  }, [noteFromComputerKey, registerPressedNote, shiftKeyboardOctave, startNote]);

  const handleKeyUp = useCallback((event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    const noteId = keyboardNotesRef.current.get(key);
    if (!noteId) {
      return;
    }

    event.preventDefault();
    keyboardNotesRef.current.delete(key);
    unregisterPressedNote(noteId);
    if (!extrasRef.current.arpeggiatorEnabled) {
      releaseNote(noteId);
    }
  }, [releaseNote, unregisterPressedNote]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [handleKeyDown, handleKeyUp]);

  const pianoKey = (key: NoteKey) => {
    const isHeld = activeNotes.get(key.id)?.status === 'held' ||
      (extras.arpeggiatorEnabled && pressedNotes.has(key.id));
    return {
      type: 'button' as const,
      onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => handlePointerDown(event, key),
      onPointerUp: finishPointer,
      onPointerCancel: finishPointer,
      'aria-label': `Play ${key.label}`,
      'data-held': isHeld || undefined,
    };
  };
  const whiteKeyShare = 100 / Math.max(displayedWhiteKeys.length, 1);

  return (
    <div
      data-testid="additive-synth-lab"
      className="grid grid-cols-1 gap-x-8 gap-y-8 p-4 text-[var(--text-primary)] sm:p-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"
      style={{ overflowAnchor: 'none' }}
    >
      <div className="min-w-0 space-y-6">
        <section>
          <h3 className="type-title mt-0 mb-2">{isSounding ? 'Live waveform' : 'Harmonic sum'}</h3>
          <WaveformPlot samples={liveWaveSamples} isSounding={isSounding} />
          <Readout variant="inline" className="mt-2 min-h-6 text-base">
            <Readout.Group label="Playing">{heldNoteValue}</Readout.Group>
            {lowestVoice ? (
              <Readout.Value label={<>Fundamental <i>f</i></>} value={formatNumber(lowestVoice.frequency, 1)} unit="Hz" />
            ) : null}
          </Readout>
        </section>

        <section ref={pianoRef}>
          <div className="relative w-full touch-none select-none" style={{ height: WHITE_KEY_HEIGHT }}>
            <div className="absolute inset-0 flex">
              {displayedWhiteKeys.map((key) => (
                <button
                  key={key.id}
                  {...pianoKey(key)}
                  className="flex min-w-0 items-end justify-center rounded-b-md border border-[#8a8a8a] bg-white pb-2 text-xs font-semibold text-[#444] transition-colors data-held:bg-[var(--accent-blue)] data-held:text-[var(--on-accent)]"
                  style={{ width: `${whiteKeyShare}%` }}
                >
                  {key.label.startsWith('C') || pianoWidth / displayedWhiteKeys.length > 26 ? key.label : ''}
                </button>
              ))}
            </div>

            {displayedBlackKeys.map((key) => (
              <button
                key={key.id}
                {...pianoKey(key)}
                className="absolute top-0 z-10 -translate-x-1/2 rounded-b-md border border-[#8a8a8a] bg-[#1c1c1c] transition-colors data-held:bg-[var(--accent-blue)]"
                style={{
                  left: `${(key.whiteIndex - firstDisplayedWhiteIndex + 1) * whiteKeyShare}%`,
                  width: `${0.62 * whiteKeyShare}%`,
                  height: BLACK_KEY_HEIGHT,
                }}
              />
            ))}
          </div>

          <ControlBar align="start" className="mt-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => shiftKeyboardOctave(-1)}
              disabled={keyboardRootOctave <= KEYBOARD_ROOT_MIN_OCTAVE}
            >
              Octave down
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => shiftKeyboardOctave(1)}
              disabled={keyboardRootOctave >= KEYBOARD_ROOT_MAX_OCTAVE}
            >
              Octave up
            </Button>
            <Button type="button" variant="secondary" onClick={releaseAllNotes} disabled={!isSounding}>
              Stop all notes
            </Button>
          </ControlBar>
          <p className="type-supporting mt-2 mb-0 hidden sm:block">
            On a computer keyboard, the row from A to ; plays {computerKeyboardRangeLabel}, with the sharps on the row above.
            Z and X change octave.
          </p>
        </section>

        <section>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
            <h3 className="type-title m-0">Spectrogram</h3>
            <Segmented
              label="Frequency scale"
              value={spectrogramScale}
              onChange={setSpectrogramScale}
              options={[
                { value: 'log', label: 'Logarithmic' },
                { value: 'linear', label: 'Linear' },
              ]}
            />
          </div>
          <div className="relative overflow-hidden rounded-[var(--radius-control)] bg-[var(--surface-plot)]">
            <canvas
              ref={spectrogramCanvasRef}
              width={SPECTROGRAM_COLUMNS}
              height={SPECTROGRAM_ROWS}
              className="block h-64 w-full"
              role="img"
              aria-label="Live spectrogram, with frequency going up and time going right"
            />
            {spectrogramTicks.map((tick) => (
              <span
                key={tick.hz}
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 flex -translate-y-1/2 items-center gap-2 pl-2 text-xs text-[var(--text-muted)]"
                style={{ top: `${(tick.row / (SPECTROGRAM_ROWS - 1)) * 100}%` }}
              >
                <span className="w-8 rounded bg-[var(--surface-plot)] text-right tabular-nums">{tick.label}</span>
                <span className="h-px flex-1 bg-[var(--grid-line)] opacity-60" />
              </span>
            ))}
          </div>
          <p className="type-supporting mt-2 mb-0">
            Frequency (Hz) goes up and time goes right. Stronger frequencies stand out more.
          </p>
        </section>
      </div>

      <div className="min-w-0 space-y-6">
        <section>
          <h3 className="type-title mt-0 mb-2">Start from a sound</h3>
          <div className="flex flex-wrap gap-2">
            {[{ key: 'custom', label: 'Your own' }, ...PRESETS].map(({ key, label }) => {
              const preset = PRESETS.find((candidate) => candidate.key === key);
              const active = activePresetKey === key;
              return (
                <Button
                  key={key}
                  type="button"
                  variant={active ? 'primary' : 'secondary'}
                  aria-pressed={active}
                  onClick={() => (preset ? applyPreset(preset) : applyCustomPreset())}
                >
                  {label}
                </Button>
              );
            })}
          </div>
          <p className="type-supporting mt-2 mb-0">
            {PRESETS.find((preset) => preset.key === activePresetKey)?.detail ?? 'The last sound you shaped yourself'}
          </p>
        </section>

        <section>
          <h3 className="type-title mt-0 mb-2">Harmonic amplitudes</h3>
          <HarmonicBarGraph harmonics={harmonics} onChange={updateHarmonic} />
          <ControlBar align="start" className="mt-3">
            <Button type="button" variant="secondary" onClick={randomizeHarmonics}>
              Randomize
            </Button>
            <Button type="button" variant="secondary" onClick={resetSynth}>
              Reset everything
            </Button>
          </ControlBar>
        </section>

        <section>
          <h3 className="type-title mt-0 mb-2">Loudness over time (ADSR)</h3>
          <EnvelopeEditor
            envelope={envelope}
            onChange={(nextEnvelope) => {
              envelopeRef.current = nextEnvelope;
              setEnvelope(nextEnvelope);
              saveCustomRecipe(harmonicsRef.current, nextEnvelope);
            }}
          />
        </section>

        <details className="border-t border-[var(--grid-line)] pt-3">
          <summary className="cursor-pointer font-semibold">More controls</summary>
          <div className="mt-3 space-y-3">
            <Slider
              label="Tone filter"
              unit="% open"
              min={0}
              max={100}
              value={Math.round(extras.tone * 100)}
              onChange={(percent) => updateExtras({ tone: percent / 100 })}
            />
            <Slider
              label="Unison spread"
              unit="cents"
              min={0}
              max={MAX_UNISON_SPREAD_CENTS}
              step={0.5}
              value={extras.unisonSpread}
              onChange={(unisonSpread) => updateExtras({ unisonSpread })}
            />
            <Slider
              label="Vibrato depth"
              unit="cents"
              min={0}
              max={MAX_VIBRATO_DEPTH_CENTS}
              step={0.25}
              value={extras.vibratoDepth}
              onChange={(vibratoDepth) => updateExtras({ vibratoDepth })}
            />
            <Slider
              label="Vibrato rate"
              unit="Hz"
              min={2.5}
              max={8}
              step={0.1}
              value={extras.vibratoRate}
              disabled={extras.vibratoDepth <= 0}
              onChange={(vibratoRate) => updateExtras({ vibratoRate })}
            />
            <ControlBar align="start">
              <Toggle label="Soft limiter" checked={extras.softLimit} onChange={(softLimit) => updateExtras({ softLimit })} />
              <Toggle
                label="Arpeggiator"
                checked={extras.arpeggiatorEnabled}
                onChange={(arpeggiatorEnabled) => updateExtras({ arpeggiatorEnabled })}
              />
            </ControlBar>
            {extras.arpeggiatorEnabled && (
              <>
                <Slider
                  label="Arpeggio rate"
                  unit="notes/s"
                  min={1}
                  max={12}
                  step={0.25}
                  value={extras.arpeggiatorRate}
                  onChange={(arpeggiatorRate) => updateExtras({ arpeggiatorRate })}
                />
                <Slider
                  label="Note length"
                  unit="% of step"
                  min={12}
                  max={95}
                  value={Math.round(extras.arpeggiatorGate * 100)}
                  onChange={(percent) => updateExtras({ arpeggiatorGate: percent / 100 })}
                />
              </>
            )}
          </div>
        </details>
      </div>
    </div>
  );
}
