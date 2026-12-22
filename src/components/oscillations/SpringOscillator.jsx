import React, { useEffect, useRef, useState } from 'react';
import { Arrow } from '../shared/Arrow';
import { Button, ControlBar, PlayButton, Select, Slider } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { usePlotWidth } from '../shared/usePlotWidth';
import { MotionPlots } from './MotionPlots';

const DISPLAY_RANGE = 2.2;
const START_POSITION = 1.5;
const HISTORY_WINDOW = 6;
const CRITICAL_DAMPING_RATIO = 0.9999;

const HEIGHT = 210;
const SPRING_Y = 118;
const WALL_X = 14;
const ANCHOR_X = WALL_X + 12;

const COLORS = {
  position: 'var(--accent-blue)',
  velocity: 'var(--accent-green)',
  acceleration: 'var(--accent-red)',
  force: 'var(--accent-purple)',
};

// How long each arrow is, as a fraction of the plot's width per unit.
const ARROWS = {
  none: { label: 'None' },
  position: { label: 'Position x', symbol: 'x' },
  velocity: { label: 'Velocity v', symbol: 'v', scale: 0.03 },
  force: { label: 'Spring force', symbol: 'F', subscript: 's', scale: 0.0075 },
  acceleration: { label: 'Acceleration a', symbol: 'a', scale: 0.0075 },
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const fixed = (value, digits = 2) => {
  const text = value.toFixed(digits);
  return Number(text) === 0 ? text.replace('-', '') : text;
};

const stillAt = (position, velocity = 0) => ({
  time: 0,
  position,
  velocity,
  history: [{ time: 0, position, velocity }],
});

const springPath = (startX, endX) => {
  const lead = 12;
  const coils = 12;
  const usable = Math.max(20, endX - startX - 2 * lead);
  const zigzag = Array.from({ length: coils }, (_, index) =>
    `L ${(startX + lead + (usable * (index + 0.5)) / coils).toFixed(1)} ${SPRING_Y + (index % 2 === 0 ? -16 : 16)}`,
  );
  return `M ${startX} ${SPRING_Y} h ${lead} ${zigzag.join(' ')} L ${(endX - lead).toFixed(1)} ${SPRING_Y} H ${endX.toFixed(1)}`;
};

const getOscillatorTerms = ({ mass, springConstant, dampingRatio }) => {
  const clampedDampingRatio = clamp(dampingRatio, 0, 1);
  const omega0 = Math.sqrt(springConstant / mass);
  const alpha = clampedDampingRatio * omega0;
  const isCriticallyDamped = clampedDampingRatio >= CRITICAL_DAMPING_RATIO;
  const dampedOmega = isCriticallyDamped ? 0 : omega0 * Math.sqrt(Math.max(0, 1 - clampedDampingRatio * clampedDampingRatio));

  return {
    omega0,
    alpha,
    dampedOmega,
    dampingRatio: clampedDampingRatio,
    isCriticallyDamped,
  };
};

const getAcceleration = ({ position, velocity, omega0, alpha }) => -2 * alpha * velocity - omega0 * omega0 * position;

const advanceOscillatorState = ({ position, velocity, dt, omega0, alpha, dampedOmega, isCriticallyDamped }) => {
  if (dt <= 0) {
    return { position, velocity };
  }

  const previousPosition = position;
  const previousVelocity = velocity;

  if (isCriticallyDamped) {
    const expTerm = Math.exp(-omega0 * dt);
    return {
      position: expTerm * (previousPosition * (1 + omega0 * dt) + previousVelocity * dt),
      velocity: expTerm * (previousVelocity * (1 - omega0 * dt) - previousPosition * omega0 * omega0 * dt),
    };
  }

  const sinTerm = Math.sin(dampedOmega * dt);
  const cosTerm = Math.cos(dampedOmega * dt);
  const expTerm = Math.exp(-alpha * dt);
  const alphaOverOmega = alpha / dampedOmega;

  return {
    position:
      expTerm *
      (previousPosition * (cosTerm + alphaOverOmega * sinTerm) + previousVelocity * (sinTerm / dampedOmega)),
    velocity:
      expTerm *
      (previousVelocity * (cosTerm - alphaOverOmega * sinTerm) - previousPosition * ((omega0 * omega0) / dampedOmega) * sinTerm),
  };
};

const getMechanicalEnergy = ({ position, velocity, mass, springConstant }) =>
  0.5 * springConstant * position * position + 0.5 * mass * velocity * velocity;

const getLaunchVelocityLimit = ({ position, mass, springConstant }) => {
  const remainingAmplitudeSquared = Math.max(0, DISPLAY_RANGE * DISPLAY_RANGE - position * position);
  return Math.sqrt((springConstant / mass) * remainingAmplitudeSquared);
};

function EnergyRow({ label, value, parts, scale, note }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)_5rem] items-center gap-3 text-sm">
      <span>{label}</span>
      <span className="flex h-3 overflow-hidden rounded-sm bg-[var(--surface-plot)]" aria-hidden="true">
        {parts.map(([part, color]) => (
          <span key={color} style={{ width: `${Math.min(100, (part / scale) * 100)}%`, background: color }} />
        ))}
      </span>
      <span className="text-right font-mono tabular-nums">{fixed(value)} J</span>
      {note ? <span className="type-supporting col-span-3">{note}</span> : null}
    </div>
  );
}

export default function SpringOscillator() {
  const [mass, setMass] = useState(2);
  const [springConstant, setSpringConstant] = useState(10);
  const [dampingRatio, setDampingRatio] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [arrow, setArrow] = useState('none');
  const [sim, setSim] = useState(() => stillAt(START_POSITION));
  // The mechanical energy at the last release, or since the mass or spring changed.
  const [startEnergy, setStartEnergy] = useState(0.5 * 10 * START_POSITION ** 2);
  const [plotRef, width] = usePlotWidth(280, 1200);
  const svgRef = useRef(null);
  const simRef = useRef(sim);
  const dragRef = useRef(null);

  const commit = (next) => {
    simRef.current = next;
    setSim(next);
  };

  const hold = (position, velocity = 0) => {
    commit(stillAt(clamp(position, -DISPLAY_RANGE, DISPLAY_RANGE), velocity));
    setStartEnergy(getMechanicalEnergy({ ...simRef.current, mass, springConstant }));
  };

  const changeSystem = (next) => {
    const system = { mass, springConstant, ...next };
    setMass(system.mass);
    setSpringConstant(system.springConstant);
    setStartEnergy(getMechanicalEnergy({ ...simRef.current, ...system }));
  };

  useEffect(() => {
    if (!isPlaying) return undefined;
    const terms = getOscillatorTerms({ mass, springConstant, dampingRatio });
    let last;
    let frame = requestAnimationFrame(function tick(now) {
      const dt = clamp((now - (last ?? now)) / 1000, 0, 0.04);
      last = now;
      const previous = simRef.current;
      const moved = advanceOscillatorState({ ...previous, ...terms, dt });
      const time = previous.time + dt;
      commit({
        time,
        ...moved,
        history: [...previous.history, { time, ...moved }].filter((sample) => time - sample.time <= HISTORY_WINDOW),
      });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, mass, springConstant, dampingRatio]);

  const massWidth = clamp(width * 0.1, 48, 100);
  const massHeight = massWidth * 0.72;
  const equilibriumX = width * 0.56;
  const pxPerMeter =
    Math.min(equilibriumX - ANCHOR_X - massWidth / 2 - 44, width - equilibriumX - massWidth / 2 - 10) / DISPLAY_RANGE;
  const massX = equilibriumX + sim.position * pxPerMeter;

  const pointerPosition = (event) => {
    const rect = svgRef.current.getBoundingClientRect();
    return ((event.clientX - rect.left) * (width / rect.width) - equilibriumX) / pxPerMeter;
  };

  const startDrag = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    svgRef.current.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      offset: pointerPosition(event) - simRef.current.position,
      at: performance.now(),
    };
    setIsPlaying(false);
    hold(simRef.current.position);
  };

  const moveDrag = (event) => {
    const drag = dragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    const now = performance.now();
    const position = clamp(pointerPosition(event) - drag.offset, -DISPLAY_RANGE, DISPLAY_RANGE);
    const limit = getLaunchVelocityLimit({ position, mass, springConstant });
    const speed = (position - simRef.current.position) / Math.max((now - drag.at) / 1000, 0.001);
    drag.at = now;
    hold(position, clamp(speed, -limit, limit));
  };

  const endDrag = (event) => {
    const drag = dragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    const { position, velocity } = simRef.current;
    // Held still before letting go: released from rest.
    hold(position, performance.now() - drag.at > 80 ? 0 : velocity);
    setIsPlaying(Math.abs(position) > 0.01 || Math.abs(simRef.current.velocity) > 0.01);
  };

  const nudge = (event) => {
    const step = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1 }[event.key];
    if (step) {
      event.preventDefault();
      setIsPlaying(false);
      hold(simRef.current.position + step);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setIsPlaying((playing) => !playing);
    }
  };

  const terms = getOscillatorTerms({ mass, springConstant, dampingRatio });
  const acceleration = getAcceleration({ ...sim, ...terms });
  const potential = 0.5 * springConstant * sim.position ** 2;
  const kinetic = 0.5 * mass * sim.velocity ** 2;
  const total = potential + kinetic;
  const energyScale = Math.max(startEnergy, total, 0.001);
  const idealPeriod = (2 * Math.PI) / terms.omega0;
  const period = terms.isCriticallyDamped ? null : (2 * Math.PI) / terms.dampedOmega;

  const caption = terms.isCriticallyDamped
    ? 'At critical damping, the mass returns to equilibrium without oscillating.'
    : dampingRatio > 0
      ? 'Damping removes energy, so each swing is smaller than the last.'
      : 'With no damping, the motion repeats forever.';

  const { symbol, subscript, scale } = ARROWS[arrow];
  const arrowValue = { velocity: sim.velocity, force: -springConstant * sim.position, acceleration }[arrow] ?? 0;
  const arrowY = SPRING_Y - massHeight / 2 - 20;
  const arrowStart = arrow === 'position' ? equilibriumX : massX;
  const arrowEnd =
    arrow === 'position' ? massX : massX + clamp(arrowValue * scale, -0.42, 0.42) * width;
  const showArrow = arrow !== 'none' && Math.abs(arrowEnd - arrowStart) > 3;

  // The fastest this mass and spring can move from the widest pull sets the velocity graph's scale.
  const topSpeed = DISPLAY_RANGE * terms.omega0;
  const speedTick = topSpeed >= 10 ? 10 : topSpeed >= 5 ? 5 : 2;
  const plusMinus = (value) => [{ value, label: value }, { value: -value, label: `−${value}` }];

  const lastTime = sim.history[sim.history.length - 1].time;

  return (
    <div className="space-y-5 p-4 text-[var(--text-primary)] sm:p-6">
      <div>
        <div ref={plotRef}>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${HEIGHT}`}
            className="block h-auto w-full touch-pan-y select-none rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
            role="group"
            aria-label="A mass on a spring"
            fontSize="14"
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <line x1={equilibriumX} x2={equilibriumX} y1="40" y2="178" stroke="var(--text-muted)" strokeDasharray="6 6" />
            <text x={equilibriumX} y="198" textAnchor="middle" fill="var(--text-muted)">
              equilibrium, <tspan fontStyle="italic">x</tspan> = 0
            </text>
            <line
              x1={WALL_X}
              x2={width - 10}
              y1={SPRING_Y + massHeight / 2 + 2}
              y2={SPRING_Y + massHeight / 2 + 2}
              stroke="var(--text-muted)"
              strokeWidth="2"
            />
            <rect x={WALL_X} y="58" width="12" height={SPRING_Y + massHeight / 2 + 3 - 58} fill="var(--text-primary)" />
            <path d={springPath(ANCHOR_X, massX - massWidth / 2)} fill="none" stroke="var(--accent-blue)" strokeWidth="4" strokeLinejoin="round" />

            <g
              role="slider"
              tabIndex={0}
              aria-label="Mass. Arrow keys pull it, and Enter lets go."
              aria-valuemin={-DISPLAY_RANGE}
              aria-valuemax={DISPLAY_RANGE}
              aria-valuenow={Number(fixed(sim.position))}
              aria-valuetext={`${fixed(sim.position)} meters from equilibrium`}
              className="group cursor-grab touch-none outline-none active:cursor-grabbing"
              onPointerDown={startDrag}
              onKeyDown={nudge}
            >
              <rect
                x={massX - massWidth / 2}
                y={SPRING_Y - massHeight / 2}
                width={massWidth}
                height={massHeight}
                rx="6"
                fill="var(--surface-elevated)"
                stroke="var(--text-primary)"
                strokeWidth="2.5"
                className="group-focus-visible:stroke-[var(--accent-red)]"
              />
              <text x={massX} y={SPRING_Y + 6} textAnchor="middle" fill="var(--text-primary)" fontSize="18" fontStyle="italic">m</text>
            </g>

            {showArrow ? (
              <>
                <Arrow x1={arrowStart} x2={arrowEnd} y1={arrowY} y2={arrowY} color={COLORS[arrow]} />
                <text x={(arrowStart + arrowEnd) / 2} y={arrowY - 11} textAnchor="middle" fill={COLORS[arrow]} fontSize="16" fontWeight="600" fontStyle="italic">
                  {symbol}
                  {subscript ? <tspan dy="4" fontSize="11">{subscript}</tspan> : null}
                </text>
              </>
            ) : null}
          </svg>
        </div>
        <p className="type-supporting mt-2 mb-0">
          {isPlaying ? caption : 'Drag the mass and let go, or press Play.'}
        </p>
      </div>

      <ControlBar align="start" className="gap-x-6">
        <PlayButton playing={isPlaying} onToggle={() => setIsPlaying((playing) => !playing)} />
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setIsPlaying(false);
            hold(START_POSITION);
          }}
        >
          Reset
        </Button>
        <Select
          label="Show an arrow for"
          value={arrow}
          onChange={setArrow}
          options={Object.entries(ARROWS).map(([value, { label }]) => ({ value, label }))}
        />
      </ControlBar>
      <ControlBar align="start" className="gap-x-8">
        <Slider label={<>Mass <i>m</i></>} unit="kg" min={0.6} max={3.2} step={0.1} value={mass} format={(value) => fixed(value, 1)} onChange={(value) => changeSystem({ mass: value })} />
        <Slider label={<>Spring constant <i>k</i></>} unit="N/m" min={4} max={18} step={0.5} value={springConstant} format={(value) => fixed(value, 1)} onChange={(value) => changeSystem({ springConstant: value })} />
        <Slider label="Damping" unit="1 = critical" min={0} max={1} step={0.01} value={dampingRatio} format={fixed} onChange={setDampingRatio} />
      </ControlBar>

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <MotionPlots
          start={Math.max(0, lastTime - HISTORY_WINDOW)}
          duration={HISTORY_WINDOW}
          ariaLabel={`Position and velocity over the last ${HISTORY_WINDOW} seconds`}
          panes={[
            {
              key: 'position',
              label: <>Position <tspan fontStyle="italic">x</tspan> (m)</>,
              color: COLORS.position,
              range: DISPLAY_RANGE * 1.2,
              levels: plusMinus(2),
              points: sim.history.map((sample) => [sample.time, sample.position]),
              showLatest: true,
            },
            {
              key: 'velocity',
              label: <>Velocity <tspan fontStyle="italic">v</tspan> (m/s)</>,
              color: COLORS.velocity,
              range: topSpeed * 1.2,
              levels: plusMinus(speedTick),
              points: sim.history.map((sample) => [sample.time, sample.velocity]),
              showLatest: true,
            },
          ]}
        />

        <div className="space-y-5">
          <div className="space-y-2">
            <h3 className="type-title mt-0 mb-3">Energy</h3>
            <EnergyRow label={<>Spring potential <i>U</i><sub>s</sub></>} value={potential} parts={[[potential, COLORS.position]]} scale={energyScale} />
            <EnergyRow label={<>Kinetic <i>K</i></>} value={kinetic} parts={[[kinetic, COLORS.velocity]]} scale={energyScale} />
            <EnergyRow
              label={<>Total <i>E</i></>}
              value={total}
              parts={[[potential, COLORS.position], [kinetic, COLORS.velocity]]}
              scale={energyScale}
              note={dampingRatio > 0 && startEnergy > 0 ? `${fixed((total / startEnergy) * 100, 0)}% of the starting energy is left.` : null}
            />
          </div>
          <Readout variant="inline" className="text-base tabular-nums">
            <Readout.Value label={<i>x</i>} value={fixed(sim.position)} unit="m" />
            <Readout.Value label={<i>v</i>} value={fixed(sim.velocity)} unit="m/s" />
            <Readout.Value label={<i>a</i>} value={fixed(acceleration)} unit="m/s²" />
            {period === null ? null : (
              <>
                <Readout.Value label={<>Period <i>T</i></>} value={fixed(period)} unit="s" />
                <Readout.Value label={<>Frequency <i>f</i></>} value={fixed(1 / period)} unit="Hz" />
              </>
            )}
            {dampingRatio > 0 ? (
              <Readout.Value label="Period without damping" value={fixed(idealPeriod)} unit="s" />
            ) : null}
          </Readout>
        </div>
      </div>
    </div>
  );
}
