import React, { useEffect, useRef, useState } from 'react';
import { Arrow } from '../shared/Arrow';
import { Button, ControlBar, PlayButton, Segmented, Slider } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { usePlotWidth } from '../shared/usePlotWidth';
import { useAutoplay } from '../shared/useReducedMotion';

const MODE_OPTIONS = {
  single: { label: '1 oscillator', count: 1 },
  pair: { label: '2 oscillators', count: 2 },
  five: { label: '5 oscillators', count: 5 },
  chain: { label: 'Chain (40)', count: 40 },
};

const HEIGHT = 270;
const BASELINE_Y = 135;
const POST_X = 16;

const HISTORY_WINDOW = 6;
const RESPONSE_WINDOW = 3.2;
const MAX_FRAME_STEP = 0.04;
const MAX_SUBSTEP = 1 / 600;
const MAX_DISPLAY_DISPLACEMENT = 1.75;
const PIXELS_PER_UNIT = 58;

const MIN_FREQUENCY = 0;
const MAX_FREQUENCY = 3;
const MIN_COUPLING = 8;
const MAX_COUPLING = 120;
const MIN_DAMPING = 0.01;
const MAX_DAMPING = 1.3;
const MIN_DRIVE = 0.2;
const MAX_DRIVE = 2.5;
// One driven mass has to move forty, so the chain needs a stronger drive to
// show its pattern within a few swings.
const MAX_CHAIN_DRIVE = 20;
const CHAIN_DAMPING = 0.1;

const DEFAULT_MODE = 'pair';
const DEFAULT_COUPLING = 18;
const DEFAULT_DAMPING = 0.24;
const DEFAULT_DRIVE = 0.58;
const DEFAULT_FREQUENCY = getPresetFrequencies(DEFAULT_MODE, DEFAULT_COUPLING).lower;

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

const formatNumber = (value, digits = 2) => {
  const fixed = value.toFixed(digits);
  return fixed === '-0.00' || fixed === '-0.0' ? fixed.slice(1) : fixed;
};

function getMassCount(mode) {
  return MODE_OPTIONS[mode].count;
}

function getNaturalFrequencies(mode, coupling) {
  const count = getMassCount(mode);
  const base = Math.sqrt(coupling) / Math.PI;

  if (count === 1) {
    const single = base * Math.sin(Math.PI / 4);
    return [single, null];
  }

  return [1, 2].map((modeIndex) => base * Math.sin((modeIndex * Math.PI) / (2 * (count + 1))));
}

function getPresetFrequencies(mode, coupling) {
  const [lower, higher] = getNaturalFrequencies(mode, coupling);

  return {
    off:
      mode === 'pair'
        ? clamp(lower * 0.72, MIN_FREQUENCY, MAX_FREQUENCY)
        : clamp((higher ?? lower) * 1.35, MIN_FREQUENCY, MAX_FREQUENCY),
    lower: clamp(lower, MIN_FREQUENCY, MAX_FREQUENCY),
    higher: higher === null ? null : clamp(higher, MIN_FREQUENCY, MAX_FREQUENCY),
  };
}

function createInitialState(mode) {
  const count = getMassCount(mode);
  const displacements = Array(count).fill(0);

  return {
    time: 0,
    displacements,
    velocities: Array(count).fill(0),
    history: [
      {
        time: 0,
        displacements: displacements.slice(),
      },
    ],
  };
}

function computeAccelerations(displacements, velocities, time, params) {
  const drive = params.driveAmplitude * Math.sin(2 * Math.PI * params.driveFrequency * time);
  const count = displacements.length;
  const accelerations = Array(count).fill(0);

  for (let index = 0; index < count; index += 1) {
    const left = index === 0 ? 0 : displacements[index - 1];
    const right = index === count - 1 ? 0 : displacements[index + 1];

    accelerations[index] =
      params.coupling * (left - 2 * displacements[index] + right) -
      params.damping * velocities[index] +
      (index === 0 ? drive : 0);
  }

  return accelerations;
}

function advanceState(state, dt, params) {
  if (dt <= 0) {
    return;
  }

  const substeps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
  const step = dt / substeps;

  // Use small fixed substeps so the driven chain stays stable as the sliders move.
  for (let substep = 0; substep < substeps; substep += 1) {
    const accelerations = computeAccelerations(
      state.displacements,
      state.velocities,
      state.time,
      params,
    );

    for (let index = 0; index < state.velocities.length; index += 1) {
      state.velocities[index] = clamp(
        state.velocities[index] + accelerations[index] * step,
        -10,
        10,
      );
    }

    for (let index = 0; index < state.displacements.length; index += 1) {
      state.displacements[index] = clamp(
        state.displacements[index] + state.velocities[index] * step,
        -2.3,
        2.3,
      );
    }

    state.time += step;
  }
}

function appendSnapshot(state) {
  state.history.push({
    time: state.time,
    displacements: state.displacements.slice(),
  });

  while (state.history.length > 1 && state.time - state.history[0].time > HISTORY_WINDOW) {
    state.history.shift();
  }
}

function getResponsePeaks(history, count, lastTime) {
  const cutoff = Math.max(0, lastTime - RESPONSE_WINDOW);
  const peaks = Array(count).fill(0);

  history.forEach((snapshot) => {
    if (snapshot.time < cutoff) {
      return;
    }

    for (let index = 0; index < count; index += 1) {
      peaks[index] = Math.max(peaks[index], Math.abs(snapshot.displacements[index] ?? 0));
    }
  });

  return peaks;
}

function getPairCorrelation(history, lastTime) {
  const cutoff = Math.max(0, lastTime - RESPONSE_WINDOW);
  let sum12 = 0;
  let sum11 = 0;
  let sum22 = 0;

  history.forEach((snapshot) => {
    if (snapshot.time < cutoff || snapshot.displacements.length < 2) {
      return;
    }

    const [a, b] = snapshot.displacements;
    sum12 += a * b;
    sum11 += a * a;
    sum22 += b * b;
  });

  const denominator = Math.sqrt(sum11 * sum22);
  return denominator > 1e-8 ? sum12 / denominator : 0;
}

/** How many stretches of the chain were moving in opposite directions, at the recent moment they moved most. */
function getSectionCount(history, lastTime) {
  let fullest = [];
  let largest = 0;
  history.forEach(({ time, displacements }) => {
    if (time < lastTime - RESPONSE_WINDOW) return;
    const size = displacements.reduce((sum, value) => sum + Math.abs(value), 0);
    if (size > largest) {
      largest = size;
      fullest = displacements;
    }
  });
  return countSignChanges(fullest) + 1;
}

function countSignChanges(values) {
  let lastSign = 0;
  let changes = 0;

  values.forEach((value) => {
    if (Math.abs(value) < 0.06) {
      return;
    }

    const sign = value >= 0 ? 1 : -1;

    if (lastSign !== 0 && sign !== lastSign) {
      changes += 1;
    }

    lastSign = sign;
  });

  return changes;
}

function getModeStory({ mode, peaks, sections, correlation, driveFrequency, frequencies }) {
  if (Math.max(...peaks, 0) < 0.06) {
    return 'The motion is still small. Near a resonance it builds up over a few swings.';
  }

  if (mode === 'single') {
    return Math.abs(driveFrequency - frequencies[0]) < 0.05
      ? 'Resonance: the drive matches the natural frequency, so the motion builds up.'
      : 'Away from resonance: the drive and the natural rhythm do not match, so the motion stays smaller.';
  }

  if (mode === 'pair') {
    if (correlation > 0.45) return 'Lower mode: the two masses move together.';
    if (correlation < -0.45) return 'Higher mode: the two masses move in opposite directions.';
    return 'A mix of both modes: neither pattern has taken over.';
  }

  return sections === 1
    ? 'The whole chain bends in one arch, like its lowest mode.'
    : `The chain splits into ${sections} sections, and each moves opposite to the one beside it.`;
}

function buildFrame(state, params) {
  const count = state.displacements.length;
  const frequencies = getNaturalFrequencies(params.mode, params.coupling);
  const peaks = getResponsePeaks(state.history, count, state.time);
  const correlation = params.mode === 'pair' ? getPairCorrelation(state.history, state.time) : 0;

  return {
    time: state.time,
    displacements: state.displacements.slice(),
    peaks,
    driveSignal: Math.sin(2 * Math.PI * params.driveFrequency * state.time),
    story: getModeStory({
      mode: params.mode,
      peaks,
      sections: getSectionCount(state.history, state.time),
      correlation,
      driveFrequency: params.driveFrequency,
      frequencies,
    }),
  };
}

function buildSpringPath(start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy) || 1;

  if (distance < 26) {
    return `${start.x},${start.y} ${end.x},${end.y}`;
  }

  const ux = dx / distance;
  const uy = dy / distance;
  const px = -uy;
  const py = ux;
  const lead = Math.min(24, distance * 0.14);
  const tail = lead;
  const usable = Math.max(distance - lead - tail, 1);
  const coilCount = Math.max(5, Math.round(distance / 36));
  const amplitude = Math.min(10, distance * 0.12);
  const points = [];

  points.push(`${start.x},${start.y}`);
  points.push(`${start.x + ux * lead},${start.y + uy * lead}`);

  for (let coilIndex = 0; coilIndex < coilCount; coilIndex += 1) {
    const t = (coilIndex + 0.5) / coilCount;
    const baseX = start.x + ux * (lead + usable * t);
    const baseY = start.y + uy * (lead + usable * t);
    const direction = coilIndex % 2 === 0 ? 1 : -1;

    points.push(`${baseX + px * amplitude * direction},${baseY + py * amplitude * direction}`);
  }

  points.push(`${end.x - ux * tail},${end.y - uy * tail}`);
  points.push(`${end.x},${end.y}`);

  return points.join(' ');
}

export default function CoupledResonanceExplorer() {
  const [mode, setMode] = useState(DEFAULT_MODE);
  const [coupling, setCoupling] = useState(DEFAULT_COUPLING);
  const [damping, setDamping] = useState(DEFAULT_DAMPING);
  const [driveAmplitude, setDriveAmplitude] = useState(DEFAULT_DRIVE);
  const [driveFrequency, setDriveFrequency] = useState(DEFAULT_FREQUENCY);
  const [isRunning, setIsRunning] = useAutoplay();
  const [frame, setFrame] = useState(() =>
    buildFrame(createInitialState(DEFAULT_MODE), {
      mode: DEFAULT_MODE,
      coupling: DEFAULT_COUPLING,
      damping: DEFAULT_DAMPING,
      driveAmplitude: DEFAULT_DRIVE,
      driveFrequency: DEFAULT_FREQUENCY,
    }),
  );

  const controlsRef = useRef({
    mode,
    coupling,
    damping,
    driveAmplitude,
    driveFrequency,
  });
  const runningRef = useRef(isRunning);
  const simRef = useRef(createInitialState(DEFAULT_MODE));
  const lastTimestampRef = useRef(0);
  const svgRef = useRef(null);
  const [plotRef, width] = usePlotWidth(280, 1200);
  const dragRef = useRef({
    active: false,
    pointerId: null,
    massIndex: -1,
    pointerOffsetY: 0,
    targetDisplacement: 0,
  });

  useEffect(() => {
    controlsRef.current = {
      mode,
      coupling,
      damping,
      driveAmplitude,
      driveFrequency,
    };
  }, [mode, coupling, damping, driveAmplitude, driveFrequency]);

  useEffect(() => {
    runningRef.current = isRunning;
  }, [isRunning]);

  useEffect(() => {
    const nextState = createInitialState(mode);
    simRef.current = nextState;
    lastTimestampRef.current = 0;
    setFrame(
      buildFrame(nextState, {
        mode,
        coupling,
        damping,
        driveAmplitude,
        driveFrequency,
      }),
    );
  }, [mode]);

  const handleModeChange = (nextMode) => {
    const toChain = nextMode === 'chain';
    const system = toChain
      ? { coupling: MAX_COUPLING, damping: CHAIN_DAMPING, drive: MAX_CHAIN_DRIVE }
      : mode === 'chain'
        ? { coupling: DEFAULT_COUPLING, damping: DEFAULT_DAMPING, drive: DEFAULT_DRIVE }
        : { coupling, damping, drive: driveAmplitude };
    // Stay on the same preset, at the new system's own frequency for it.
    const nextPresets = getPresetFrequencies(nextMode, system.coupling);
    const nextFrequency = nextPresets[activePreset] ?? (toChain || mode === 'chain' || activePreset ? nextPresets.lower : driveFrequency);

    setMode(nextMode);
    setCoupling(system.coupling);
    setDamping(system.damping);
    setDriveAmplitude(system.drive);
    setDriveFrequency(nextFrequency);
  };

  useEffect(() => {
    let frameId = 0;

    const animate = (timestamp) => {
      if (!lastTimestampRef.current) {
        lastTimestampRef.current = timestamp;
      }

      const dt = Math.min((timestamp - lastTimestampRef.current) / 1000, MAX_FRAME_STEP);
      lastTimestampRef.current = timestamp;

      if (runningRef.current) {
        advanceState(simRef.current, dt, controlsRef.current);
        appendSnapshot(simRef.current);
      }

      if (dragRef.current.active && dragRef.current.massIndex >= 0) {
        const { massIndex, targetDisplacement } = dragRef.current;

        if (simRef.current.displacements[massIndex] !== undefined) {
          simRef.current.displacements[massIndex] = targetDisplacement;
          simRef.current.velocities[massIndex] = 0;
        }
      }

      setFrame(buildFrame(simRef.current, controlsRef.current));
      frameId = window.requestAnimationFrame(animate);
    };

    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  const resetSimulation = () => {
    const nextState = createInitialState(mode);
    simRef.current = nextState;
    lastTimestampRef.current = 0;
    runningRef.current = true;
    setIsRunning(true);
    setFrame(
      buildFrame(nextState, {
        mode,
        coupling,
        damping,
        driveAmplitude,
        driveFrequency,
      }),
    );
  };

  const frequencies = getNaturalFrequencies(mode, coupling);
  const presets = getPresetFrequencies(mode, coupling);
  const count = getMassCount(mode);
  const spacing = (width - 2 * POST_X) / (count + 1);
  const radius = Math.min(count === 1 ? 32 : count === 2 ? 28 : 22, Math.max(3, spacing * 0.3));
  const masses = frame.displacements.map((value, index) => ({
    index,
    value,
    x: POST_X + spacing * (index + 1),
    y: BASELINE_Y - clamp(value, -MAX_DISPLAY_DISPLACEMENT, MAX_DISPLAY_DISPLACEMENT) * PIXELS_PER_UNIT,
  }));
  const anchors = [{ x: POST_X, y: BASELINE_Y }, ...masses, { x: width - POST_X, y: BASELINE_Y }];
  const activePreset =
    Object.entries(presets).find(([, value]) => value !== null && Math.abs(value - driveFrequency) < 0.02)?.[0] ?? '';
  const driven = masses[0];
  const driveLength = frame.driveSignal * 40;
  const driveStart = driven.y - Math.sign(driveLength) * radius;

  const getPointerInStage = (event) => {
    const rect = svgRef.current.getBoundingClientRect();
    const scale = width / rect.width;
    return { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale };
  };

  const updateDraggedMass = (event) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== event.pointerId || !svgRef.current) {
      return;
    }

    const point = getPointerInStage(event);
    const y = point.y - dragRef.current.pointerOffsetY;
    const targetDisplacement = clamp(
      (BASELINE_Y - y) / PIXELS_PER_UNIT,
      -MAX_DISPLAY_DISPLACEMENT,
      MAX_DISPLAY_DISPLACEMENT,
    );

    dragRef.current.targetDisplacement = targetDisplacement;

    const { massIndex } = dragRef.current;
    if (simRef.current.displacements[massIndex] !== undefined) {
      simRef.current.displacements[massIndex] = targetDisplacement;
      simRef.current.velocities[massIndex] = 0;
      setFrame(buildFrame(simRef.current, controlsRef.current));
    }
  };

  const finishDrag = (event) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== event.pointerId) {
      return;
    }

    dragRef.current = {
      active: false,
      pointerId: null,
      massIndex: -1,
      pointerOffsetY: 0,
      targetDisplacement: 0,
    };

    svgRef.current?.releasePointerCapture?.(event.pointerId);
  };

  const handleStagePointerDown = (event) => {
    if (event.button !== 0 || !svgRef.current) {
      return;
    }

    const point = getPointerInStage(event);
    const grabRadius = Math.max(radius * 2.4, Math.min(spacing * 0.8, 18));
    let closestMass = null;
    let closestDistance = Number.POSITIVE_INFINITY;

    masses.forEach((mass) => {
      const distance = Math.hypot(point.x - mass.x, point.y - mass.y);

      if (distance < closestDistance) {
        closestDistance = distance;
        closestMass = mass;
      }
    });

    if (!closestMass || closestDistance > grabRadius) {
      return;
    }

    event.preventDefault();
    svgRef.current.setPointerCapture?.(event.pointerId);

    dragRef.current = {
      active: true,
      pointerId: event.pointerId,
      massIndex: closestMass.index,
      pointerOffsetY: point.y - closestMass.y,
      targetDisplacement: closestMass.value,
    };
  };

  return (
    <div className="space-y-4 p-4 text-[var(--text-primary)] sm:p-6">
      <ControlBar align="start">
        <Segmented
          label="Number of oscillators"
          value={mode}
          onChange={handleModeChange}
          options={Object.entries(MODE_OPTIONS).map(([value, { label }]) => ({ value, label }))}
        />
        <PlayButton playing={isRunning} onToggle={() => setIsRunning((current) => !current)} />
        <Button type="button" variant="secondary" onClick={resetSimulation}>Reset</Button>
      </ControlBar>

      <div>
        <div ref={plotRef}>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            className="block h-auto w-full cursor-grab touch-pan-x select-none rounded-[var(--radius-control)] bg-[var(--surface-plot)] active:cursor-grabbing"
            role="img"
            aria-label={`${count === 1 ? 'One mass' : `A row of ${count} masses`} joined by springs, with the first one driven up and down`}
            onPointerDown={handleStagePointerDown}
            onPointerMove={updateDraggedMass}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
          >
            <line x1={POST_X} x2={width - POST_X} y1={BASELINE_Y} y2={BASELINE_Y} stroke="var(--text-muted)" strokeDasharray="6 6" opacity="0.6" />
            <g stroke="var(--text-primary)" strokeWidth="6">
              <line x1={POST_X} x2={POST_X} y1={BASELINE_Y - 60} y2={BASELINE_Y + 60} />
              <line x1={width - POST_X} x2={width - POST_X} y1={BASELINE_Y - 60} y2={BASELINE_Y + 60} />
            </g>
            <g fill="none" stroke="var(--accent-blue)" strokeWidth={count <= 5 ? 3 : 1.5} strokeLinejoin="round">
              {anchors.slice(0, -1).map((point, index) => (
                <polyline key={index} points={buildSpringPath(point, anchors[index + 1])} />
              ))}
            </g>
            {masses.map((mass) => (
              <circle
                key={mass.index}
                cx={mass.x}
                cy={mass.y}
                r={radius}
                fill={count > 5 ? 'var(--text-primary)' : 'var(--surface-elevated)'}
                stroke="var(--text-primary)"
                strokeWidth={count > 5 ? 0 : 2.5}
              />
            ))}
            <Arrow x1={driven.x} x2={driven.x} y1={driveStart} y2={driveStart - driveLength} color="var(--accent-red)" />
          </svg>
        </div>
        <p className="type-supporting mt-2 mb-0">
          {frame.story} The red arrow is the driving force. You can also drag any mass.
        </p>
      </div>

      <ControlBar align="start" className="gap-x-6">
        <Segmented
          label="Drive frequency presets"
          value={activePreset}
          onChange={(name) => setDriveFrequency(presets[name])}
          options={[
            { value: 'off', label: 'Off resonance' },
            { value: 'lower', label: mode === 'single' ? 'Resonance' : 'Lower mode' },
            ...(presets.higher === null ? [] : [{ value: 'higher', label: 'Higher mode' }]),
          ]}
        />
        <Readout variant="inline" className="text-base">
          <Readout.Value label={mode === 'single' ? 'Natural frequency' : 'Lower mode'} value={formatNumber(frequencies[0])} unit="Hz" />
          {frequencies[1] === null ? null : (
            <Readout.Value label="Higher mode" value={formatNumber(frequencies[1])} unit="Hz" />
          )}
        </Readout>
      </ControlBar>

      <ControlBar align="start" className="gap-x-8">
        <Slider label={<>Drive frequency <i>f</i></>} unit="Hz" min={MIN_FREQUENCY} max={MAX_FREQUENCY} step={0.01} value={driveFrequency} format={formatNumber} onChange={setDriveFrequency} />
        <Slider label="Drive strength" min={MIN_DRIVE} max={mode === 'chain' ? MAX_CHAIN_DRIVE : MAX_DRIVE} step={0.01} value={driveAmplitude} format={formatNumber} onChange={setDriveAmplitude} />
        <Slider label="Coupling strength" min={MIN_COUPLING} max={MAX_COUPLING} step={0.5} value={coupling} format={(value) => formatNumber(value, 1)} onChange={setCoupling} />
        <Slider label="Damping" min={MIN_DAMPING} max={MAX_DAMPING} step={0.01} value={damping} format={formatNumber} onChange={setDamping} />
      </ControlBar>
    </div>
  );
}
