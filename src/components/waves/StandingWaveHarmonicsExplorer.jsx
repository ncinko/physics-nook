import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Music2 } from 'lucide-react';

import { Button, ControlBar, PlayButton, Segmented, Slider, Toggle } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { Span } from '../shared/Span';
import { usePlotWidth } from '../shared/usePlotWidth';
import { useAutoplay } from '../shared/useReducedMotion';

const HEIGHT = 300;
const MARGIN = 40;
const BASELINE_Y = 130;
const AMPLITUDE = 72;
const WALL_HALF_HEIGHT = 86;

const SAMPLE_COUNT = 260;
const MIN_LENGTH = 0.25;
const MAX_LENGTH = 1.2;
const MIN_SPEED = 120;
const MAX_SPEED = 600;
const MAX_MODE = 6;
const AUDIO_DURATION = 1.45;
const AUDIO_ATTACK = 0.02;
const AUDIO_DECAY = 0;
const AUDIO_RELEASE = 0.28;

const BOUNDARIES = {
  fixed: { label: 'String fixed at both ends', start: 'node', end: 'node' },
  openOpen: { label: 'Pipe open at both ends', start: 'antinode', end: 'antinode' },
  openClosed: { label: 'Pipe closed at one end', start: 'node', end: 'antinode' },
};

const INSTRUMENTS = [
  {
    key: 'guitar',
    label: 'Guitar',
    boundary: 'fixed',
    length: 0.65,
    speed: 326,
    mix: [1, 0.46, 0.31, 0.2, 0.14, 0.1],
    envelope: { attack: 0.008, decay: 0.34, sustain: 0.28, release: 0.32, duration: 1.6 },
  },
  {
    key: 'violin',
    label: 'Violin',
    boundary: 'fixed',
    length: 0.33,
    speed: 290,
    mix: [1, 0.58, 0.37, 0.29, 0.2, 0.16],
    envelope: { attack: 0.16, decay: 0.18, sustain: 0.86, release: 0.34, duration: 1.7 },
  },
  {
    key: 'flute',
    label: 'Flute',
    boundary: 'openOpen',
    length: 0.66,
    speed: 343,
    mix: [1, 0.22, 0.11, 0.07, 0.04, 0.03],
    envelope: { attack: 0.12, decay: 0.16, sustain: 0.76, release: 0.38, duration: 1.65 },
  },
  {
    key: 'clarinet',
    label: 'Clarinet',
    boundary: 'openClosed',
    length: 0.66,
    speed: 343,
    mix: [1, 0.42, 0.24, 0.14, 0.09, 0.06],
    envelope: { attack: 0.05, decay: 0.14, sustain: 0.72, release: 0.3, duration: 1.65 },
  },
];

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function formatNumber(value, digits = 2) {
  const fixed = value.toFixed(digits);
  return fixed === '-0.00' || fixed === '-0.0' ? fixed.slice(1) : fixed;
}

function getModeInfo(boundaryKey, modeIndex, length, speed) {
  if (boundaryKey === 'openClosed') {
    const harmonicNumber = 2 * modeIndex - 1;
    const wavelength = (4 * length) / harmonicNumber;

    return {
      modeIndex,
      harmonicNumber,
      wavelength,
      frequency: speed / wavelength,
    };
  }

  const wavelength = (2 * length) / modeIndex;

  return {
    modeIndex,
    harmonicNumber: modeIndex,
    wavelength,
    frequency: speed / wavelength,
  };
}

function getShapeValue(boundaryKey, modeIndex, u) {
  if (boundaryKey === 'fixed') {
    return Math.sin(modeIndex * Math.PI * u);
  }

  if (boundaryKey === 'openOpen') {
    return Math.cos(modeIndex * Math.PI * u);
  }

  return Math.sin(((2 * modeIndex - 1) * Math.PI * u) / 2);
}

function getMarkers(boundaryKey, modeIndex) {
  if (boundaryKey === 'fixed') {
    return {
      nodes: Array.from({ length: modeIndex + 1 }, (_, index) => index / modeIndex),
      antinodes: Array.from({ length: modeIndex }, (_, index) => (index + 0.5) / modeIndex),
    };
  }

  if (boundaryKey === 'openOpen') {
    return {
      nodes: Array.from({ length: modeIndex }, (_, index) => (2 * index + 1) / (2 * modeIndex)),
      antinodes: Array.from({ length: modeIndex + 1 }, (_, index) => index / modeIndex),
    };
  }

  const harmonicNumber = 2 * modeIndex - 1;

  return {
    nodes: Array.from({ length: modeIndex }, (_, index) => (2 * index) / harmonicNumber),
    antinodes: Array.from({ length: modeIndex }, (_, index) => (2 * index + 1) / harmonicNumber),
  };
}

/** The curve scaled by `scale`: ±1 for its extremes, anything between for a moment. */
function buildPath(boundaryKey, modeIndex, scale, toX) {
  return Array.from({ length: SAMPLE_COUNT + 1 }, (_, index) => {
    const u = index / SAMPLE_COUNT;
    const y = BASELINE_Y - AMPLITUDE * scale * getShapeValue(boundaryKey, modeIndex, u);
    return `${index === 0 ? 'M' : 'L'} ${toX(u).toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
}

export default function StandingWaveHarmonicsExplorer() {
  const [instrumentKey, setInstrumentKey] = useState('guitar');
  const initialInstrument = INSTRUMENTS[0];
  const [boundaryKey, setBoundaryKey] = useState(initialInstrument.boundary);
  const [length, setLength] = useState(initialInstrument.length);
  const [speed, setSpeed] = useState(initialInstrument.speed);
  const [modeIndex, setModeIndex] = useState(1);
  const [isPlaying, setIsPlaying] = useAutoplay();
  const [isMuted, setIsMuted] = useState(true);
  const [time, setTime] = useState(0);
  const frameRef = useRef(null);
  const lastTimestampRef = useRef(null);
  const audioContextRef = useRef(null);
  const activeAudioRef = useRef(null);
  const soundIdRef = useRef(0);
  const [plotRef, width] = usePlotWidth();

  const stopActiveAudio = useCallback((fadeOut = 0.05) => {
    const context = audioContextRef.current;
    const activeAudio = activeAudioRef.current;

    if (!context || !activeAudio) {
      activeAudioRef.current = null;
      return;
    }

    const now = context.currentTime;

    try {
      activeAudio.masterGain.gain.cancelScheduledValues(now);
      if (fadeOut > 0) {
        activeAudio.masterGain.gain.setTargetAtTime(0.0001, now, fadeOut / 3);
      } else {
        activeAudio.masterGain.gain.setValueAtTime(0.0001, now);
      }
    } catch {
      // The browser may already be tearing the audio graph down.
    }

    activeAudio.oscillators.forEach((oscillator) => {
      try {
        oscillator.stop(now + Math.max(fadeOut, 0));
      } catch {
        // Oscillators can only be stopped once.
      }
    });

    window.setTimeout(() => {
      activeAudio.gainNodes.forEach((gainNode) => {
        try {
          gainNode.disconnect();
        } catch {
          // The node may already be disconnected by a prior cleanup.
        }
      });

      try {
        activeAudio.masterGain.disconnect();
      } catch {
        // The node may already be disconnected by a prior cleanup.
      }
    }, Math.max(fadeOut * 1000 + 40, 40));

    activeAudioRef.current = null;
  }, []);

  const getAudioContext = useCallback(() => {
    if (typeof window === 'undefined') {
      return null;
    }

    if (!audioContextRef.current) {
      const AudioContextConstructor = window.AudioContext;

      if (!AudioContextConstructor) {
        return null;
      }

      audioContextRef.current = new AudioContextConstructor();
    }

    return audioContextRef.current;
  }, []);

  const playPartials = useCallback(
    async (partials, masterLevel = 0.24, envelope = {}) => {
      if (isMuted) {
        stopActiveAudio();
        return;
      }

      const context = getAudioContext();

      if (!context) {
        return;
      }

      if (context.state === 'suspended') {
        try {
          await context.resume();
        } catch {
          return;
        }
      }

      const audiblePartials = partials.filter(
        (partial) =>
          Number.isFinite(partial.frequency) &&
          partial.frequency > 0 &&
          partial.frequency < context.sampleRate / 2 &&
          partial.strength > 0,
      );

      if (audiblePartials.length === 0) {
        return;
      }

      soundIdRef.current += 1;
      const soundId = soundIdRef.current;

      stopActiveAudio();

      const now = context.currentTime;
      const duration = envelope.duration ?? AUDIO_DURATION;
      const attack = envelope.attack ?? AUDIO_ATTACK;
      const decay = envelope.decay ?? AUDIO_DECAY;
      const release = envelope.release ?? AUDIO_RELEASE;
      const sustain = clamp(envelope.sustain ?? 1, 0.01, 1);
      const end = now + duration;
      const attackEnd = Math.min(now + attack, end);
      const decayEnd = Math.min(attackEnd + decay, end);
      const releaseStart = Math.max(decayEnd, end - release);
      const totalStrength = audiblePartials.reduce((sum, partial) => sum + partial.strength, 0);
      const masterGain = context.createGain();
      const oscillators = [];
      const gainNodes = [];
      const peakLevel = Math.max(masterLevel, 0.0001);
      const sustainLevel = Math.max(peakLevel * sustain, 0.0001);

      masterGain.gain.setValueAtTime(0.0001, now);

      if (attackEnd > now) {
        masterGain.gain.exponentialRampToValueAtTime(peakLevel, attackEnd);
      } else {
        masterGain.gain.setValueAtTime(peakLevel, now);
      }

      if (decayEnd > attackEnd) {
        masterGain.gain.exponentialRampToValueAtTime(sustainLevel, decayEnd);
      } else {
        masterGain.gain.setValueAtTime(sustainLevel, attackEnd);
      }

      masterGain.gain.setValueAtTime(sustainLevel, releaseStart);

      if (end > releaseStart) {
        masterGain.gain.exponentialRampToValueAtTime(0.0001, end);
      } else {
        masterGain.gain.setValueAtTime(0.0001, end);
      }

      masterGain.connect(context.destination);

      audiblePartials.forEach((partial) => {
        const oscillator = context.createOscillator();
        const gainNode = context.createGain();
        const partialLevel = partial.strength / totalStrength;

        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(partial.frequency, now);
        gainNode.gain.setValueAtTime(partialLevel, now);

        oscillator.connect(gainNode);
        gainNode.connect(masterGain);
        oscillator.start(now);
        oscillator.stop(end + 0.02);

        oscillators.push(oscillator);
        gainNodes.push(gainNode);
      });

      activeAudioRef.current = { gainNodes, masterGain, oscillators };

      window.setTimeout(() => {
        if (soundIdRef.current !== soundId) {
          return;
        }

        gainNodes.forEach((gainNode) => {
          try {
            gainNode.disconnect();
          } catch {
            // The node may already be disconnected by a prior cleanup.
          }
        });

        try {
          masterGain.disconnect();
        } catch {
          // The node may already be disconnected by a prior cleanup.
        }

        activeAudioRef.current = null;
      }, (duration + 0.15) * 1000);
    },
    [getAudioContext, isMuted, stopActiveAudio],
  );

  useEffect(() => {
    if (!isPlaying) {
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
      }
      frameRef.current = null;
      lastTimestampRef.current = null;
      return undefined;
    }

    const tick = (timestamp) => {
      const previous = lastTimestampRef.current ?? timestamp;
      const dt = clamp((timestamp - previous) / 1000, 0.001, 0.04);
      lastTimestampRef.current = timestamp;
      setTime((current) => current + dt);
      frameRef.current = requestAnimationFrame(tick);
    };

    frameRef.current = requestAnimationFrame(tick);

    return () => {
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
      }
      frameRef.current = null;
      lastTimestampRef.current = null;
    };
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      stopActiveAudio(0);
      const context = audioContextRef.current;
      audioContextRef.current = null;

      if (context && context.state !== 'closed') {
        context.close().catch(() => {});
      }
    };
  }, [stopActiveAudio]);

  const instrument = INSTRUMENTS.find((entry) => entry.key === instrumentKey) ?? initialInstrument;
  const boundary = BOUNDARIES[boundaryKey];
  const modeInfo = getModeInfo(boundaryKey, modeIndex, length, speed);
  const markers = useMemo(() => getMarkers(boundaryKey, modeIndex), [boundaryKey, modeIndex]);
  const toX = (u) => MARGIN + u * (width - 2 * MARGIN);
  // Slowed down so that the eye can follow it, but still faster for a higher note.
  const shownFrequency = clamp(modeInfo.frequency * 0.0016, 0.25, 2.4);
  const motion = Math.cos(2 * Math.PI * shownFrequency * time);
  const harmonicRows = Array.from({ length: MAX_MODE }, (_, index) => {
    const rowMode = index + 1;
    const rowInfo = getModeInfo(boundaryKey, rowMode, length, speed);
    const rawStrength = instrument.mix[index] ?? 0;

    return {
      ...rowInfo,
      strength: rawStrength,
      isSelected: rowMode === modeIndex,
    };
  });
  const selectedHarmonicStrength = harmonicRows[modeIndex - 1]?.strength ?? 1;

  const playSelectedHarmonic = (nextModeInfo = modeInfo, strength = selectedHarmonicStrength) => {
    if (strength <= 0) {
      stopActiveAudio();
      return;
    }

    const selectedLevel = 0.24 * clamp(strength, 0, 1);

    void playPartials([{ frequency: nextModeInfo.frequency, strength: 1 }], selectedLevel);
  };

  const playHarmonicMix = () => {
    void playPartials(
      harmonicRows.map((row) => ({
        frequency: row.frequency,
        strength: row.strength,
      })),
      0.28,
      instrument.envelope,
    );
  };

  const selectMode = (nextModeIndex) => {
    const nextModeInfo = getModeInfo(boundaryKey, nextModeIndex, length, speed);
    const nextStrength = instrument.mix[nextModeIndex - 1] ?? 0;

    setModeIndex(nextModeIndex);
    playSelectedHarmonic(nextModeInfo, nextStrength);
  };

  const toggleMute = () => {
    if (!isMuted) {
      stopActiveAudio();
    }

    setIsMuted((muted) => !muted);
  };

  const applyInstrument = (nextInstrument) => {
    stopActiveAudio();
    setInstrumentKey(nextInstrument.key);
    setBoundaryKey(nextInstrument.boundary);
    setLength(nextInstrument.length);
    setSpeed(nextInstrument.speed);
    setModeIndex(1);
    setTime(0);
  };

  const isString = boundaryKey === 'fixed';
  const isOddOnly = boundaryKey === 'openClosed';

  return (
    <div className="space-y-4 p-4 text-[var(--text-primary)] sm:p-6">
      <ControlBar align="start">
        <Segmented
          label="Instrument"
          value={instrumentKey}
          onChange={(key) => applyInstrument(INSTRUMENTS.find((entry) => entry.key === key))}
          options={INSTRUMENTS.map((entry) => ({ value: entry.key, label: entry.label }))}
        />
        <PlayButton playing={isPlaying} onToggle={() => setIsPlaying((playing) => !playing)} />
      </ControlBar>

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <div ref={plotRef}>
            <svg
              viewBox={`0 0 ${width} ${HEIGHT}`}
              className="block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
              role="img"
              aria-label={`${boundary.label}: standing wave with ${markers.nodes.length} nodes and ${markers.antinodes.length} antinodes`}
              fontSize="14"
            >
              <text x={toX(0)} y="24" fill="var(--text-muted)" textAnchor="start">{boundary.start}</text>
              <text x={toX(1)} y="24" fill="var(--text-muted)" textAnchor="end">{boundary.end}</text>

              <line x1={toX(0)} x2={toX(1)} y1={BASELINE_Y} y2={BASELINE_Y} stroke="var(--text-muted)" strokeDasharray="6 6" opacity="0.6" />

              <g stroke="var(--text-muted)" strokeWidth="3" strokeLinecap="round">
                {!isString && (
                  <>
                    <line x1={toX(0)} x2={toX(1)} y1={BASELINE_Y - WALL_HALF_HEIGHT} y2={BASELINE_Y - WALL_HALF_HEIGHT} />
                    <line x1={toX(0)} x2={toX(1)} y1={BASELINE_Y + WALL_HALF_HEIGHT} y2={BASELINE_Y + WALL_HALF_HEIGHT} />
                  </>
                )}
                {boundary.start === 'node' && (
                  <line x1={toX(0)} x2={toX(0)} y1={BASELINE_Y - WALL_HALF_HEIGHT} y2={BASELINE_Y + WALL_HALF_HEIGHT} strokeWidth="6" />
                )}
                {boundary.end === 'node' && (
                  <line x1={toX(1)} x2={toX(1)} y1={BASELINE_Y - WALL_HALF_HEIGHT} y2={BASELINE_Y + WALL_HALF_HEIGHT} strokeWidth="6" />
                )}
              </g>

              <g fill="none" stroke="var(--accent-blue)" strokeLinejoin="round">
                <path d={buildPath(boundaryKey, modeIndex, 1, toX)} strokeWidth="2" opacity="0.3" />
                <path d={buildPath(boundaryKey, modeIndex, -1, toX)} strokeWidth="2" opacity="0.3" />
                <path d={buildPath(boundaryKey, modeIndex, motion, toX)} strokeWidth="3" />
              </g>

              {markers.nodes.map((u) => (
                <circle key={`node-${u}`} cx={toX(u)} cy={BASELINE_Y} r="5" fill="var(--text-primary)" />
              ))}
              {markers.antinodes.map((u) => (
                <circle
                  key={`antinode-${u}`}
                  cx={toX(u)}
                  cy={BASELINE_Y - AMPLITUDE * motion * getShapeValue(boundaryKey, modeIndex, u)}
                  r="5"
                  fill="var(--accent-red)"
                />
              ))}

              <Span x1={toX(0)} y1={HEIGHT - 24} x2={toX(1)} y2={HEIGHT - 24} color="var(--text-muted)" />
              <text x={toX(0.5)} y={HEIGHT - 34} textAnchor="middle" fill="var(--text-muted)">
                <tspan fontStyle="italic">L</tspan> = {formatNumber(length)} m
              </text>
            </svg>
            <p className="type-supporting mt-2 mb-0">
              {isString ? 'The curve is the shape of the string.' : 'The curve is the displacement of the air along the pipe.'}{' '}
              Nodes are black and antinodes are red.
            </p>
          </div>

          <ControlBar align="start" className="gap-x-8">
            <Slider label={<>Length <i>L</i></>} unit="m" min={MIN_LENGTH} max={MAX_LENGTH} step={0.01} value={length} format={(value) => formatNumber(value)} onChange={setLength} />
            <Slider label={<>Wave speed <i>v</i></>} unit="m/s" min={MIN_SPEED} max={MAX_SPEED} step={1} value={speed} onChange={setSpeed} />
          </ControlBar>

          <Readout variant="inline" className="text-base">
            <Readout.Value label={<>Wavelength <i>λ</i></>} value={formatNumber(modeInfo.wavelength)} unit="m" />
            <Readout.Value label={<>Frequency <i>f</i></>} value={formatNumber(modeInfo.frequency, modeInfo.frequency >= 100 ? 0 : 1)} unit="Hz" />
          </Readout>
        </div>

        <div>
          <h3 className="type-title m-0">Harmonics</h3>
          <p className="type-supporting mt-1 mb-3">
            Pick one to see it{isMuted ? '' : ' and hear it'}. A longer bar is a stronger part of the {instrument.label.toLowerCase()}'s sound.
          </p>

          <div role="group" aria-label="Harmonics" className="divide-y divide-[var(--grid-line)] border-y border-[var(--grid-line)]">
            {harmonicRows.map((row) => (
              <button
                type="button"
                key={row.modeIndex}
                aria-pressed={row.isSelected}
                onClick={() => selectMode(row.modeIndex)}
                className={`grid w-full grid-cols-[3.5rem_minmax(0,1fr)_4.5rem] items-center gap-3 px-2 py-2 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent-blue)] ${
                  row.isSelected
                    ? 'bg-[color-mix(in_srgb,var(--accent-blue)_16%,transparent)] font-semibold'
                    : 'hover:bg-[color-mix(in_srgb,var(--accent-blue)_8%,transparent)]'
                }`}
              >
                <span>
                  <i>{isOddOnly ? 'm' : 'n'}</i> = {row.modeIndex}
                </span>
                <span
                  className="block h-2 bg-[var(--accent-blue)]"
                  style={{ width: `${clamp(row.strength * 100, 0, 100)}%` }}
                />
                <span className="text-right tabular-nums">
                  {formatNumber(row.frequency, row.frequency >= 100 ? 0 : 1)} Hz
                </span>
              </button>
            ))}
          </div>

          <ControlBar align="start" className="mt-4">
            <Toggle label="Sound" checked={!isMuted} onChange={toggleMute} />
            <Button
              type="button"
              variant="secondary"
              className="inline-flex items-center gap-2"
              disabled={isMuted}
              onClick={playHarmonicMix}
            >
              <Music2 className="h-4 w-4" aria-hidden="true" />
              Play all together
            </Button>
          </ControlBar>
        </div>
      </div>
    </div>
  );
}
