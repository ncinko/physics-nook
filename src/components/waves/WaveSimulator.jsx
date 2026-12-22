import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Pause, Play } from 'lucide-react';

import {
  DOMAIN_LENGTH,
  changeWave,
  compressionCenters,
  displacementAt,
  startWave,
  waveSpeed,
} from '../../lib/waves/travelingWave';
import { Button, ControlBar, Segmented, Slider } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';

const INITIAL_SETTINGS = { amplitude: 0.7, wavelength: 2.6, frequency: 1.05 };

// The plot is drawn at the width it is shown, up to MAX_WIDTH, so its labels stay
// readable on a phone. Wider than that, the whole drawing scales up.
const MIN_WIDTH = 280;
const MAX_WIDTH = 960;
const HEIGHT = 272;
const MARGIN = { left: 40, right: 20 };
const PLOT_TOP = 20;
const PLOT_BOTTOM = 222;
const REST_Y = 100;
const WAVELENGTH_Y = 200;
const TRANSVERSE_PX_PER_M = 52;
// Longitudinal motion is drawn at a fraction of the x scale. Any larger and
// neighbouring particles would pass through each other at the shortest wavelength.
const LONGITUDINAL_SCALE = 0.14;
const TRACKED_X = 5;

const fixed = (value) => value.toFixed(2);

/** A line with an arrowhead at each end, for marking a length. */
function Span({ x1, y1, x2, y2, color }) {
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  return (
    <g fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <path d="M 6 -5 L 0 0 L 6 5" transform={`translate(${x1} ${y1}) rotate(${angle})`} />
      <path d="M -6 -5 L 0 0 L -6 5" transform={`translate(${x2} ${y2}) rotate(${angle})`} />
    </g>
  );
}

export default function WaveSimulator() {
  const [mode, setMode] = useState('transverse');
  const [direction, setDirection] = useState(1);
  const [isPlaying, setIsPlaying] = useState(true);
  const [time, setTime] = useState(0);
  const [events, setEvents] = useState(() => startWave(INITIAL_SETTINGS, 1));
  // `draft` follows the slider; `settings` is what the source is doing. The source
  // changes once, when the slider is released, so one clean new wave sets off.
  const [settings, setSettings] = useState(INITIAL_SETTINGS);
  const [draft, setDraft] = useState(INITIAL_SETTINGS);
  const [width, setWidth] = useState(MAX_WIDTH);
  const plotRef = useRef(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, entry.contentRect.width))));
    });
    observer.observe(plotRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isPlaying) return undefined;
    let frame = 0;
    let previous = null;
    const tick = (timestamp) => {
      const dt = previous === null ? 0 : Math.min((timestamp - previous) / 1000, 0.04);
      previous = timestamp;
      setTime((current) => current + dt);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying]);

  const commit = (name) => (value) => {
    if (value === settings[name]) return;
    const next = { ...settings, [name]: value };
    setSettings(next);
    setDraft(next);
    setEvents(changeWave(events, next, time));
  };

  const changeDirection = (next) => {
    if (next === direction) return;
    setDirection(next);
    setTime(0);
    setEvents(startWave(settings, next));
  };

  const slider = (name, label, unit, min, max) => (
    <Slider
      label={label}
      unit={unit}
      min={min}
      max={max}
      step={0.05}
      value={draft[name]}
      format={fixed}
      onChange={(value) => setDraft((current) => ({ ...current, [name]: value }))}
      onCommit={commit(name)}
    />
  );

  const isTransverse = mode === 'transverse';
  const pxPerMeter = (width - MARGIN.left - MARGIN.right) / DOMAIN_LENGTH;
  const toX = (x) => MARGIN.left + x * pxPerMeter;
  const particle = (x) => {
    const displacement = displacementAt(events, x, time);
    return isTransverse
      ? { cx: toX(x), cy: REST_Y - displacement * TRANSVERSE_PX_PER_M }
      : { cx: toX(x + displacement * LONGITUDINAL_SCALE), cy: REST_Y };
  };

  // An even number of gaps, so that one particle rests exactly at TRACKED_X.
  const gaps = isTransverse ? 20 : 40;
  const particles = Array.from({ length: gaps + 1 }, (_, i) => (i / gaps) * DOMAIN_LENGTH);
  const dotRadius = isTransverse && width > 600 ? 5 : 3.5;
  const curve = Array.from({ length: 221 }, (_, i) => {
    const { cx, cy } = particle((i / 220) * DOMAIN_LENGTH);
    return `${i === 0 ? 'M' : 'L'} ${cx.toFixed(1)} ${cy.toFixed(1)}`;
  }).join(' ');
  const amplitudePx = settings.amplitude * TRANSVERSE_PX_PER_M;
  const wavelengthStart = toX(2);
  const wavelengthEnd = toX(2 + settings.wavelength);

  return (
    <div className="space-y-4 p-4 text-[var(--text-primary)] sm:p-6">
      <ControlBar align="start">
        <Segmented
          label="Type of wave"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'transverse', label: 'Transverse' },
            { value: 'longitudinal', label: 'Longitudinal' },
          ]}
        />
        <Segmented
          label="Direction of travel"
          value={direction}
          onChange={changeDirection}
          options={[
            { value: -1, label: <><ArrowLeft aria-hidden="true" className="h-4 w-4" /> Left</> },
            { value: 1, label: <>Right <ArrowRight aria-hidden="true" className="h-4 w-4" /></> },
          ]}
        />
        <Button
          type="button"
          variant="secondary"
          className="inline-flex min-w-24 items-center justify-center gap-2"
          onClick={() => setIsPlaying((playing) => !playing)}
        >
          {isPlaying ? <Pause aria-hidden="true" className="h-4 w-4" /> : <Play aria-hidden="true" className="h-4 w-4" />}
          {isPlaying ? 'Pause' : 'Play'}
        </Button>
      </ControlBar>

      <div ref={plotRef}>
        <svg
          viewBox={`0 0 ${width} ${HEIGHT}`}
          className="block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
          role="img"
          aria-label={`A ${mode} wave traveling to the ${direction === 1 ? 'right' : 'left'}, with its wavelength marked`}
          fontSize="14"
        >
          {!isTransverse &&
            compressionCenters(events, time).map(({ x, wavelength }) => {
              const bandWidth = 0.24 * wavelength * pxPerMeter;
              return (
                <rect
                  key={x}
                  x={toX(x) - bandWidth / 2}
                  y={PLOT_TOP + 20}
                  width={bandWidth}
                  height={2 * (REST_Y - PLOT_TOP - 20)}
                  fill="var(--accent-blue)"
                  opacity="0.16"
                />
              );
            })}

          {[0, 2, 4, 6, 8, 10].map((x) => (
            <g key={x}>
              <line x1={toX(x)} x2={toX(x)} y1={PLOT_TOP} y2={PLOT_BOTTOM} stroke="var(--grid-line)" opacity="0.6" />
              <text x={toX(x)} y={PLOT_BOTTOM + 18} textAnchor="middle" fill="var(--text-muted)">
                {x}
              </text>
            </g>
          ))}
          <text x={toX(DOMAIN_LENGTH / 2)} y={PLOT_BOTTOM + 40} textAnchor="middle" fill="var(--text-muted)">
            Position x (m)
          </text>

          <line
            x1={toX(0)}
            x2={toX(DOMAIN_LENGTH)}
            y1={REST_Y}
            y2={REST_Y}
            stroke="var(--text-muted)"
            strokeDasharray={isTransverse ? '6 6' : undefined}
            opacity="0.6"
          />

          {isTransverse && (
            <>
              <Span x1={18} y1={REST_Y} x2={18} y2={REST_Y - amplitudePx} color="var(--accent-red)" />
              <text x="18" y={REST_Y + 20} textAnchor="middle" fill="var(--accent-red)" fontStyle="italic" fontWeight="600">
                A
              </text>
              <path d={curve} fill="none" stroke="var(--accent-blue)" strokeWidth="3" strokeLinejoin="round" />
            </>
          )}

          {particles.map((x) => {
            const isTracked = x === TRACKED_X;
            return (
              <circle
                key={x}
                {...particle(x)}
                r={isTracked ? dotRadius + 2.5 : dotRadius}
                fill={isTracked ? 'var(--accent-red)' : 'var(--text-primary)'}
              />
            );
          })}

          <Span x1={wavelengthStart} y1={WAVELENGTH_Y} x2={wavelengthEnd} y2={WAVELENGTH_Y} color="var(--accent-blue)" />
          <text
            x={(wavelengthStart + wavelengthEnd) / 2}
            y={WAVELENGTH_Y - 8}
            textAnchor="middle"
            fill="var(--accent-blue)"
            fontStyle="italic"
            fontWeight="600"
          >
            λ
          </text>
        </svg>
        <p className="type-supporting mt-2 mb-0">
          {isTransverse
            ? 'Follow the red particle: it moves up and down while the wave passes.'
            : 'Follow the red particle: it moves left and right while the wave passes. The shaded bands are compressions.'}
        </p>
      </div>

      <ControlBar align="start" className="gap-x-8">
        {slider('amplitude', <>Amplitude <i>A</i></>, 'm', 0.2, 1.2)}
        {slider('wavelength', <>Wavelength <i>λ</i></>, 'm', 1.2, 4.6)}
        {slider('frequency', <>Frequency <i>f</i></>, 'Hz', 0.4, 2.2)}
      </ControlBar>

      <Readout variant="inline" className="text-base">
        <Readout.Value label={<>Wave speed <i>v</i></>} value={fixed(waveSpeed(draft))} unit="m/s" />
        <Readout.Value label={<>Period <i>T</i></>} value={fixed(1 / draft.frequency)} unit="s" />
        <Readout.Value label={<>Wave number <i>k</i></>} value={fixed((2 * Math.PI) / draft.wavelength)} unit="rad/m" />
      </Readout>
    </div>
  );
}
