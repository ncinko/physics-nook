import { useEffect, useRef, useState } from 'react';

import { PlayButton } from '../shared/InlineControls';
import { PlotLegend } from '../shared/PlotLegend';
import { usePlotWidth } from '../shared/usePlotWidth';
import { useAutoplay } from '../shared/useReducedMotion';

const HEIGHT = 300;
const MARGIN = 16;
const BASELINE_Y = 150;
// Two full crests on top of each other just fit.
const PX_PER_UNIT = 48;

const SAMPLE_COUNT = 220;
const LOOP_DURATION = 7.2;
const PULSE_WIDTH = 0.072;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function getProgress(time) {
  return (time % LOOP_DURATION) / LOOP_DURATION;
}

function pulseShape(u, center, amplitude) {
  const normalized = (u - center) / PULSE_WIDTH;
  return amplitude * Math.exp(-normalized * normalized);
}

function getCenters(time) {
  const progress = getProgress(time);

  return {
    left: -0.12 + progress * 1.24,
    right: 1.12 - progress * 1.24,
  };
}

function samplePulses({ leftAmplitude, rightAmplitude, time, width }) {
  const centers = getCenters(time);

  return Array.from({ length: SAMPLE_COUNT + 1 }, (_, index) => {
    const u = index / SAMPLE_COUNT;
    const leftValue = pulseShape(u, centers.left, leftAmplitude);
    const rightValue = pulseShape(u, centers.right, rightAmplitude);

    return {
      u,
      x: MARGIN + u * (width - 2 * MARGIN),
      leftValue,
      rightValue,
      totalValue: leftValue + rightValue,
    };
  });
}

function buildPath(samples, key) {
  return samples
    .map((sample, index) => {
      const y = BASELINE_Y - sample[key] * PX_PER_UNIT;
      return `${index === 0 ? 'M' : 'L'} ${sample.x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(' ');
}

function getOverlapLabel({ leftAmplitude, rightAmplitude, time }) {
  const { left, right } = getCenters(time);
  const separation = Math.abs(left - right);

  if (separation > 0.18) {
    return 'Separate pulses: the total wave mostly matches each individual pulse.';
  }

  if (leftAmplitude * rightAmplitude > 0) {
    return 'Constructive overlap: same-sign pulses add into a taller crest or deeper trough.';
  }

  if (leftAmplitude * rightAmplitude < 0) {
    return 'Destructive overlap: opposite-sign pulses partially cancel while they pass through.';
  }

  return 'One side is flat, so the total wave follows the pulse from the other side.';
}

function VerticalAmplitudeSlider({ label, value, color, onChange }) {
  return (
    <label className="type-supporting flex flex-col items-center justify-center gap-2">
      <span>crest</span>
      <input
        type="range"
        min="-1.4"
        max="1.4"
        step="0.05"
        value={value}
        onChange={(event) => onChange(parseFloat(event.target.value))}
        aria-label={label}
        className="h-52 w-8 cursor-pointer"
        style={{ accentColor: color, writingMode: 'vertical-lr', direction: 'rtl' }}
      />
      <span>trough</span>
    </label>
  );
}

export default function PulseSuperpositionInline() {
  const [leftAmplitude, setLeftAmplitude] = useState(1);
  const [rightAmplitude, setRightAmplitude] = useState(0.85);
  const [isPlaying, setIsPlaying] = useAutoplay();
  const [time, setTime] = useState(0);
  const frameRef = useRef(null);
  const lastTimestampRef = useRef(null);
  const [plotRef, width] = usePlotWidth(180);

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

  const samples = samplePulses({ leftAmplitude, rightAmplitude, time, width });
  const leftPath = buildPath(samples, 'leftValue');
  const rightPath = buildPath(samples, 'rightValue');
  const totalPath = buildPath(samples, 'totalValue');
  const overlapLabel = getOverlapLabel({ leftAmplitude, rightAmplitude, time });

  return (
    <section className="not-prose my-8 text-[var(--text-primary)]">
      <div className="grid grid-cols-[3rem_minmax(0,1fr)_3rem] items-center gap-2 sm:gap-4">
        <VerticalAmplitudeSlider
          label="Height of the pulse from the left"
          value={leftAmplitude}
          color="var(--accent-blue)"
          onChange={setLeftAmplitude}
        />
        <div ref={plotRef}>
          <svg
            viewBox={`0 0 ${width} ${HEIGHT}`}
            className="block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
            role="img"
            aria-label="Two pulses passing through each other, with their sum"
          >
            <line x1={MARGIN} x2={width - MARGIN} y1={BASELINE_Y} y2={BASELINE_Y} stroke="var(--text-muted)" strokeDasharray="6 6" opacity="0.6" />
            <g fill="none" strokeLinejoin="round">
              <path d={totalPath} stroke="var(--text-primary)" strokeWidth="4" />
              <path d={leftPath} stroke="var(--accent-blue)" strokeWidth="2" />
              <path d={rightPath} stroke="var(--accent-red)" strokeWidth="2" strokeDasharray="7 5" />
            </g>
          </svg>
        </div>
        <VerticalAmplitudeSlider
          label="Height of the pulse from the right"
          value={rightAmplitude}
          color="var(--accent-red)"
          onChange={setRightAmplitude}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-1 sm:px-16">
        <div className="min-w-0 flex-1 basis-64">
          <PlotLegend
            items={[
              { label: 'from the left', color: 'var(--accent-blue)' },
              { label: 'from the right', color: 'var(--accent-red)', dashed: true },
              { label: 'total', color: 'var(--text-primary)', thick: true },
            ]}
          />
          <p className="type-supporting mt-1 mb-0 min-h-12">{overlapLabel}</p>
        </div>
        <PlayButton playing={isPlaying} onToggle={() => setIsPlaying((playing) => !playing)} />
      </div>
    </section>
  );
}
