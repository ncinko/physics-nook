import { useEffect, useRef, useState } from 'react';

import { ControlBar, PlayButton, Segmented } from '../shared/InlineControls';
import { PlotLegend } from '../shared/PlotLegend';
import { usePlotWidth } from '../shared/usePlotWidth';
import { useAutoplay } from '../shared/useReducedMotion';

const SAMPLE_COUNT = 190;
const LOOP_DURATION = 8.4;
const PULSE_WIDTH = 0.075;
const PARTICLE_ROWS = 5;
const MARGIN = 16;
// The boundary sits this far across the drawing, with the outside to its right.
const BOUNDARY_FRACTION = 0.72;
const LANE_HEIGHT = 136;
const PULSE_HEIGHT = 50;

const MODES = {
  fixedString: {
    label: 'Fixed string end',
    exterior: 'rigid support',
    takeaway: 'The string cannot move at the fixed end, so the pulse reflects upside down and the two cancel there.',
    lanes: [
      {
        key: 'displacement',
        title: 'String displacement',
        label: 'node',
        incidentAmp: 0.58,
        reflectedAmp: -0.58,
        transmittedAmp: 0,
      },
    ],
  },
  closedPipe: {
    label: 'Closed pipe end',
    exterior: 'closed wall',
    takeaway: 'Air cannot move through the wall, so its displacement cancels there. The pressure reflects upright and doubles.',
    lanes: [
      { key: 'pressure', title: 'Pressure', label: 'antinode', incidentAmp: 0.5, reflectedAmp: 0.5, transmittedAmp: 0 },
      {
        key: 'motion',
        title: 'Air displacement',
        label: 'node',
        incidentAmp: 0.5,
        reflectedAmp: -0.5,
        transmittedAmp: 0,
        phaseOffset: 0.11,
      },
    ],
  },
  openPipe: {
    label: 'Open pipe end',
    exterior: 'outside air',
    takeaway: 'The pressure at the opening stays near that of the outside air, so the pressure reflects upside down. A little of the sound escapes.',
    lanes: [
      { key: 'pressure', title: 'Pressure', label: 'node', incidentAmp: 0.5, reflectedAmp: -0.5, transmittedAmp: 0.18 },
      {
        key: 'motion',
        title: 'Air displacement',
        label: 'antinode',
        incidentAmp: 0.5,
        reflectedAmp: 0.5,
        transmittedAmp: 0.28,
        phaseOffset: 0.11,
      },
    ],
  },
};

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/**
 * Positions run from 0 at the left edge to 1 at the boundary and carry on past it
 * at the same scale, so a pulse keeps its speed and width as it leaves the pipe.
 */
function getStage(width) {
  const left = MARGIN;
  const right = width - MARGIN;
  const boundary = left + (right - left) * BOUNDARY_FRACTION;
  return { width, left, right, boundary, toX: (u) => left + u * (boundary - left), end: (right - left) / (boundary - left) };
}

function positiveModulo(value, modulus) {
  return ((value % modulus) + modulus) % modulus;
}

function getPulseProgress(time) {
  return positiveModulo(time, LOOP_DURATION) / LOOP_DURATION;
}

function pulseShape(u, center, amplitude) {
  const normalized = (u - center) / PULSE_WIDTH;
  return amplitude * Math.exp(-normalized * normalized);
}

function getPulseCenters(time) {
  const progress = getPulseProgress(time);
  const incident = -0.24 + progress * 2.48;

  return {
    incident,
    reflected: 2 - incident,
  };
}

function incidentValue(lane, u, time) {
  const centers = getPulseCenters(time);
  return pulseShape(u, centers.incident - (lane.phaseOffset ?? 0), lane.incidentAmp);
}

function reflectedValue(lane, u, time) {
  const centers = getPulseCenters(time);
  return pulseShape(u, centers.reflected + (lane.phaseOffset ?? 0), lane.reflectedAmp);
}

function transmittedValue(lane, u, time) {
  const centers = getPulseCenters(time);
  return pulseShape(u, centers.incident - (lane.phaseOffset ?? 0), lane.transmittedAmp ?? 0);
}

function totalInteriorValue(lane, u, time) {
  return incidentValue(lane, u, time) + reflectedValue(lane, u, time);
}

function buildPath(valueAt, from, to, baseline, stage) {
  return Array.from({ length: SAMPLE_COUNT + 1 }, (_, index) => {
    const u = from + (index / SAMPLE_COUNT) * (to - from);
    return `${index === 0 ? 'M' : 'L'} ${stage.toX(u).toFixed(1)} ${(baseline - valueAt(u) * PULSE_HEIGHT).toFixed(1)}`;
  }).join(' ');
}

const isOpen = (mode) => mode.lanes.some((lane) => lane.transmittedAmp > 0);

/** The wall, support, or opening at the end of the medium. */
function Boundary({ mode, stage, top, bottom }) {
  return (
    <>
      {!isOpen(mode) && (
        <rect x={stage.boundary} y={top} width={stage.right - stage.boundary} height={bottom - top} fill="var(--text-muted)" opacity="0.18" />
      )}
      <line
        x1={stage.boundary}
        x2={stage.boundary}
        y1={top}
        y2={bottom}
        stroke="var(--text-primary)"
        strokeWidth={isOpen(mode) ? 1.5 : 4}
        strokeDasharray={isOpen(mode) ? '6 5' : undefined}
      />
      <text x={(stage.boundary + stage.right) / 2} y={bottom + 20} textAnchor="middle" fill="var(--text-muted)">
        {mode.exterior}
      </text>
    </>
  );
}

function TraceDiagram({ mode, time, width }) {
  const stage = getStage(width);
  const height = mode.lanes.length * LANE_HEIGHT + 44;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
      role="img"
      aria-label={`${mode.label}: a pulse arriving at the boundary and reflecting`}
      fontSize="14"
    >
      <Boundary mode={mode} stage={stage} top={14} bottom={height - 34} />

      {mode.lanes.map((lane, index) => {
        const baseline = 28 + LANE_HEIGHT * (index + 0.5);
        const path = (valueAt, from = 0, to = 1) => buildPath(valueAt, from, to, baseline, stage);

        return (
          <g key={lane.key}>
            <line
              x1={stage.left}
              x2={isOpen(mode) ? stage.right : stage.boundary}
              y1={baseline}
              y2={baseline}
              stroke="var(--text-muted)"
              strokeDasharray="6 6"
              opacity="0.6"
            />
            <text x={stage.left} y={baseline - 48} fill="var(--text-primary)" fontWeight="600">
              {lane.title}
            </text>
            <text x={stage.boundary + 10} y={baseline - 48} fill="var(--text-primary)" fontWeight="600">
              {lane.label}
            </text>
            <g fill="none" strokeLinejoin="round">
              <path d={path((u) => totalInteriorValue(lane, u, time))} stroke="var(--text-primary)" strokeWidth="4" />
              <path d={path((u) => incidentValue(lane, u, time))} stroke="var(--accent-blue)" strokeWidth="2" />
              <path d={path((u) => reflectedValue(lane, u, time))} stroke="var(--accent-red)" strokeWidth="2" strokeDasharray="7 5" />
              {lane.transmittedAmp > 0 && (
                <path d={path((u) => transmittedValue(lane, u, time), 1, stage.end)} stroke="var(--accent-green)" strokeWidth="3" />
              )}
            </g>
          </g>
        );
      })}
    </svg>
  );
}

function ParticleDiagram({ mode, time, width }) {
  const stage = getStage(width);
  const height = 236;
  const pipeTop = 24;
  const pipeBottom = height - 44;
  const pressureLane = mode.lanes.find((lane) => lane.key === 'pressure');
  const motionLane = mode.lanes.find((lane) => lane.key === 'motion');
  const spacing = Math.max(9, Math.min(14, width / 64)) / (stage.boundary - stage.left);
  const particles = [];

  for (let u = spacing / 2; u < (isOpen(mode) ? stage.end : 1); u += spacing) {
    const inside = u < 1;
    const valueAt = inside ? totalInteriorValue : transmittedValue;
    const pressure = valueAt(pressureLane, u, time);
    const x = stage.toX(u + valueAt(motionLane, u, time) * 0.07);

    for (let row = 0; row < PARTICLE_ROWS; row += 1) {
      particles.push(
        <circle
          key={`${u}-${row}`}
          cx={x}
          cy={pipeTop + ((row + 0.5) / PARTICLE_ROWS) * (pipeBottom - pipeTop)}
          r={3 + clamp(pressure, -0.4, 0.8)}
          opacity={0.5 + clamp(pressure, -0.3, 0.5)}
        />,
      );
    }
  }

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
      role="img"
      aria-label={`${mode.label}: air particles bunching as a pulse arrives and reflects`}
      fontSize="14"
    >
      <Boundary mode={mode} stage={stage} top={pipeTop} bottom={pipeBottom} />
      <g stroke="var(--text-primary)" strokeWidth="3">
        <line x1={stage.left} x2={stage.boundary} y1={pipeTop} y2={pipeTop} />
        <line x1={stage.left} x2={stage.boundary} y1={pipeBottom} y2={pipeBottom} />
      </g>
      <g fill="var(--text-primary)">{particles}</g>
    </svg>
  );
}

export default function BoundaryReflectionExplorer() {
  const [modeKey, setModeKey] = useState('openPipe');
  const [pipeView, setPipeView] = useState('traces');
  const [isPlaying, setIsPlaying] = useAutoplay();
  const [time, setTime] = useState(0);
  const frameRef = useRef(null);
  const lastTimestampRef = useRef(null);
  const [plotRef, width] = usePlotWidth();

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

  const mode = MODES[modeKey];
  const isPipe = modeKey !== 'fixedString';
  const showsParticles = isPipe && pipeView === 'particles';

  return (
    <section className="not-prose my-8 space-y-4 text-[var(--text-primary)]">
      <ControlBar align="start">
        <Segmented
          label="Kind of boundary"
          value={modeKey}
          onChange={(key) => {
            setModeKey(key);
            setTime(0);
          }}
          options={Object.entries(MODES).map(([value, { label }]) => ({ value, label }))}
        />
        {isPipe && (
          <Segmented
            label="View"
            value={pipeView}
            onChange={setPipeView}
            options={[
              { value: 'traces', label: 'Graphs' },
              { value: 'particles', label: 'Air' },
            ]}
          />
        )}
        <PlayButton playing={isPlaying} onToggle={() => setIsPlaying((playing) => !playing)} />
      </ControlBar>

      <div ref={plotRef}>
        {showsParticles ? (
          <ParticleDiagram mode={mode} time={time} width={width} />
        ) : (
          <>
            <TraceDiagram mode={mode} time={time} width={width} />
            <PlotLegend
              className="mt-2"
              items={[
                { label: 'incident', color: 'var(--accent-blue)' },
                { label: 'reflected', color: 'var(--accent-red)', dashed: true },
                ...(isOpen(mode) ? [{ label: 'transmitted', color: 'var(--accent-green)' }] : []),
                { label: 'total', color: 'var(--text-primary)', thick: true },
              ]}
            />
          </>
        )}
        <p className="type-supporting mt-2 mb-0">{mode.takeaway}</p>
      </div>
    </section>
  );
}
