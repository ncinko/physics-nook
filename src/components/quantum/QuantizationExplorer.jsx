import React, { useMemo, useState } from 'react';
import { ControlBar, Segmented, Slider } from '../shared/InlineControls';
import { PlotLegend } from '../shared/PlotLegend';
import { Readout } from '../shared/Readout';
import { DensityCurve, StackedPlot, curvePath } from '../shared/StackedPlot';

const SAMPLE_COUNT = 480;
const ORBITAL_LETTERS = ['s', 'p', 'd', 'f', 'g'];
const POTENTIAL = 'var(--text-primary)';
const ENERGY = 'var(--accent-blue)';
const WAVE = 'var(--accent-green)';

const factorial = (value) => (value <= 1 ? 1 : value * factorial(value - 1));

const hermite = (order, x) => {
  let previous = 1;
  let current = 2 * x;
  if (order === 0) return previous;
  for (let index = 2; index <= order; index += 1) {
    [previous, current] = [current, 2 * x * current - 2 * (index - 1) * previous];
  }
  return current;
};

const laguerre = (order, alpha, x) => {
  let previous = 1;
  let current = 1 + alpha - x;
  if (order === 0) return previous;
  for (let index = 2; index <= order; index += 1) {
    [previous, current] = [current, ((2 * index - 1 + alpha - x) * current - (index - 1 + alpha) * previous) / index];
  }
  return current;
};

const sampleRange = (from, to, valueAt) =>
  Array.from({ length: SAMPLE_COUNT }, (_, index) => {
    const x = from + ((to - from) * index) / (SAMPLE_COUNT - 1);
    return { x, ...valueAt(x) };
  });

const levelsFrom = (first, last, energyOf) =>
  Array.from({ length: last - first + 1 }, (_, index) => ({ n: first + index, energy: energyOf(first + index) }));

/**
 * Each system returns the same description: its potential, its allowed energies on a
 * fixed scale (so changing a slider visibly moves them), the chosen state, and the
 * numbers and sentence that go with it.
 */
function getWell(n, width) {
  const domain = 2.3;
  const start = (domain - width) / 2;
  const samples = sampleRange(start, start + width, (x) => {
    const wave = Math.sin((n * Math.PI * (x - start)) / width);
    return { wave, density: wave * wave };
  });
  const energyOf = (level) => (level * level) / (width * width);
  return {
    range: [0, domain],
    ticks: [],
    xLabel: 'Position x',
    energyRange: [0, 25],
    levels: levelsFrom(1, 5, energyOf),
    span: [start, start + width],
    samples,
    walls: [start, start + width],
    waveHeight: 24,
    waveName: <><i>ψ<sub>n</sub></i></>,
    densityName: <>|<tspan fontStyle="italic">ψ</tspan>|²</>,
    readout: [
      ['Energy', `${energyOf(n).toFixed(2)}${n > 1 ? ` (${n * n} times the lowest)` : ''}`],
      ['Wavelength 2L/n', ((2 * width) / n).toFixed(2)],
      ['Nodes between the walls', n - 1],
    ],
    note:
      n === 1
        ? 'Even the lowest state has energy. The wave must reach zero at both walls, so it cannot be flat.'
        : 'Only waves that reach zero at both walls fit. The gaps between levels grow because energy goes as n².',
  };
}

function getOscillator(n, omega) {
  const scale = 1 / Math.sqrt(2 ** n * factorial(n));
  const samples = sampleRange(-5.25, 5.25, (x) => {
    const wave = scale * hermite(n, Math.sqrt(omega) * x) * Math.exp(-0.5 * omega * x * x);
    return { wave, density: wave * wave };
  });
  const energyOf = (level) => omega * (level + 0.5);
  const turningPoint = Math.sqrt((2 * n + 1) / omega);
  return {
    range: [-5.25, 5.25],
    ticks: [-4, -2, 0, 2, 4],
    xLabel: 'Position x',
    energyRange: [0, 11],
    levels: levelsFrom(0, 5, energyOf),
    span: [-5.25, 5.25],
    samples,
    potential: (x) => 0.5 * omega * omega * x * x,
    marks: [-turningPoint, turningPoint],
    marksName: 'classical turning points',
    waveHeight: 24,
    waveName: <><i>ψ<sub>n</sub></i></>,
    densityName: <>|<tspan fontStyle="italic">ψ</tspan>|²</>,
    readout: [
      ['Energy', energyOf(n).toFixed(2)],
      ['Gap between levels', omega.toFixed(2)],
      ['Turning points', `±${turningPoint.toFixed(2)}`],
      ['Nodes', n],
    ],
    note: 'The levels are evenly spaced. The wave leaks a little past the turning points, where a classical mass would stop.',
  };
}

function getHydrogen(n, l) {
  const radialNodes = n - l - 1;
  const scale = (2 / n) ** 1.5 * Math.sqrt(factorial(radialNodes) / (2 * n * factorial(n + l)));
  // The two highest states reach far past the others, so they need a wider view.
  const domain = n > 3 ? 72 : 36;
  const samples = sampleRange(0, domain, (r) => {
    const rho = (2 * r) / n;
    const wave = scale * rho ** l * Math.exp(-rho / 2) * laguerre(radialNodes, 2 * l + 1, rho);
    return { wave, density: r * r * wave * wave };
  });
  const peak = samples.reduce((best, sample) => (sample.density > best.density ? sample : best));
  const name = `${n}${ORBITAL_LETTERS[l]}`;
  return {
    range: [0, domain],
    ticks: n > 3 ? [0, 20, 40, 60] : [0, 10, 20, 30],
    xLabel: 'Distance r from the nucleus (Bohr radii)',
    energyRange: [-0.62, 0.24],
    levels: levelsFrom(1, 5, (level) => -0.5 / (level * level)),
    span: [0, domain],
    labelsBelow: true,
    samples,
    potential: (r) => (r > 0 ? (l * (l + 1)) / (2 * r * r) - 1 / r : Infinity * (l > 0 ? 1 : -1)),
    zeroLine: true,
    marks: [peak.x],
    marksName: 'most likely distance',
    waveHeight: 54,
    waveName: <><i>R<sub>nl</sub></i></>,
    densityName: <><tspan fontStyle="italic">r</tspan>²|<tspan fontStyle="italic">R</tspan>|²</>,
    readout: [
      ['State', name],
      ['Energy', `${(-13.6 / (n * n)).toFixed(2)} eV`.replace('-', '−')],
      ['Most likely distance', `${peak.x.toFixed(1)} Bohr radii`],
      ['Radial nodes', radialNodes],
    ],
    note:
      radialNodes > 0
        ? `The ${name} wave crosses zero ${radialNodes === 1 ? 'once' : `${['two', 'three', 'four'][radialNodes - 2]} times`}, so the probability below splits into ${radialNodes + 1} shells.`
        : `The ${name} state has no radial nodes, so there is a single shell. Its energy depends only on n.`,
  };
}

const SYSTEMS = [
  { value: 'well', label: 'Infinite well' },
  { value: 'oscillator', label: 'Harmonic oscillator' },
  { value: 'hydrogen', label: 'Hydrogen' },
];

export default function QuantizationExplorer() {
  const [system, setSystem] = useState('well');
  const [wellLevel, setWellLevel] = useState(2);
  const [boxWidth, setBoxWidth] = useState(1.2);
  const [oscillatorLevel, setOscillatorLevel] = useState(1);
  const [omega, setOmega] = useState(1);
  const [principal, setPrincipal] = useState(2);
  const [chosenAngular, setAngular] = useState(0);
  const angular = Math.min(chosenAngular, principal - 1);
  const level = { well: wellLevel, oscillator: oscillatorLevel, hydrogen: principal }[system];

  const model = useMemo(() => {
    if (system === 'well') return getWell(wellLevel, boxWidth);
    if (system === 'oscillator') return getOscillator(oscillatorLevel, omega);
    return getHydrogen(principal, angular);
  }, [angular, boxWidth, omega, oscillatorLevel, principal, system, wellLevel]);

  const { samples, span, levels, walls, potential, marks = [] } = model;
  const maxWave = Math.max(...samples.map(({ wave }) => Math.abs(wave)));
  const maxDensity = Math.max(...samples.map(({ density }) => density));

  const drawWalls = ({ toX, top, bottom, left, right }) =>
    walls ? (
      <>
        <rect x={left} y={top} width={toX(walls[0]) - left} height={bottom - top + 1} fill="var(--text-muted)" opacity="0.18" />
        <rect x={toX(walls[1])} y={top} width={right - toX(walls[1])} height={bottom - top + 1} fill="var(--text-muted)" opacity="0.18" />
        <path d={`M${toX(walls[0])} ${top}V${bottom}H${toX(walls[1])}V${top}`} fill="none" stroke={POTENTIAL} strokeWidth="3" />
      </>
    ) : null;
  const drawMarks = ({ toX, top, bottom }) =>
    marks.map((x) => <line key={x} x1={toX(x)} x2={toX(x)} y1={top} y2={bottom} stroke="var(--text-muted)" strokeDasharray="5 6" />);

  const panes = [
    {
      key: 'state',
      height: 300,
      draw: (pane) => {
        const { toX, top, bottom, left, right } = pane;
        const [low, high] = model.energyRange;
        // Keep a finite height for a potential that runs off to infinity.
        const toY = (energy) => Math.max(-1000, Math.min(2000, bottom - ((energy - low) / (high - low)) * (bottom - top)));
        const chosen = levels.find(({ n }) => n === level);
        const from = toX(span[0]);
        const to = toX(span[1]);
        // Hydrogen's levels crowd together near zero, so only label those with room.
        let lastLabel = Infinity;
        return (
          <>
            {drawWalls(pane)}
            {model.zeroLine ? <line x1={left} x2={right} y1={toY(0)} y2={toY(0)} stroke="var(--text-muted)" /> : null}
            {drawMarks(pane)}
            {levels.map(({ n, energy }) => (
              <line
                key={n}
                x1={from}
                x2={to}
                y1={toY(energy)}
                y2={toY(energy)}
                stroke={ENERGY}
                strokeWidth={n === level ? 2.5 : 1.5}
                opacity={n === level ? 1 : 0.35}
              />
            ))}
            {potential ? (
              <path d={curvePath(samples, ({ x }) => toX(x), ({ x }) => toY(potential(x)))} fill="none" stroke={POTENTIAL} strokeWidth="2.5" />
            ) : null}
            <path
              d={curvePath(samples, ({ x }) => toX(x), ({ wave }) => toY(chosen.energy) - (wave / maxWave) * model.waveHeight)}
              fill="none"
              stroke={WAVE}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            {levels.map(({ n, energy }) => {
              const y = toY(energy);
              const active = n === level;
              if (!active && (Math.abs(lastLabel - y) <= 15 || Math.abs(toY(chosen.energy) - y) <= 15)) return null;
              lastLabel = y;
              return (
                <text
                  key={n}
                  x={walls ? to + 8 : right - 4}
                  y={walls ? y + 4 : model.labelsBelow ? y + 15 : y - 5}
                  textAnchor={walls ? 'start' : 'end'}
                  fill={ENERGY}
                  fontWeight={active ? 700 : 400}
                  {...(walls ? {} : { stroke: 'var(--surface-plot)', strokeWidth: 4, paintOrder: 'stroke' })}
                >
                  <tspan fontStyle="italic">n</tspan> = {n}
                </text>
              );
            })}
          </>
        );
      },
    },
    {
      key: 'density',
      label: model.densityName,
      height: 130,
      draw: (pane) => (
        <>
          {drawWalls(pane)}
          {drawMarks(pane)}
          <DensityCurve
            samples={samples}
            toX={({ x }) => pane.toX(x)}
            toY={({ density }) => pane.bottom - (density / maxDensity) * (pane.bottom - pane.top - 24)}
            bottom={pane.bottom}
          />
        </>
      ),
    },
  ];

  return (
    <div className="space-y-4 p-4 text-[var(--text-primary)] sm:p-6">
      <Segmented label="System" value={system} onChange={setSystem} options={SYSTEMS} />

      <div>
        <StackedPlot
          key={system}
          xMin={model.range[0]}
          xMax={model.range[1]}
          ticks={model.ticks.map((value) => ({ value, label: String(value).replace('-', '−') }))}
          xLabel={model.xLabel}
          ariaLabel={`Energy levels and the n = ${level} state, above its probability density. ${model.note}`}
          panes={panes}
          maxWidth={1040}
        />
        <PlotLegend
          className="mt-2"
          items={[
            { label: 'potential energy', color: POTENTIAL },
            { label: 'allowed energies', color: ENERGY },
            { label: model.waveName, color: WAVE },
            ...(marks.length ? [{ label: model.marksName, color: 'var(--text-muted)', dashed: true }] : []),
          ]}
        />
        <p className="type-supporting mt-2 mb-0">{model.note}</p>
      </div>

      <ControlBar align="start" className="gap-x-8">
        {system === 'well' ? (
          <>
            <Slider label={<>Quantum number <i>n</i></>} min={1} max={5} value={wellLevel} onChange={setWellLevel} />
            <Slider label={<>Box width <i>L</i></>} min={1} max={2} step={0.01} value={boxWidth} format={(value) => value.toFixed(2)} onChange={setBoxWidth} />
          </>
        ) : system === 'oscillator' ? (
          <>
            <Slider label={<>Quantum number <i>n</i></>} min={0} max={5} value={oscillatorLevel} onChange={setOscillatorLevel} />
            <Slider label={<>Angular frequency <i>ω</i></>} min={0.6} max={1.8} step={0.01} value={omega} format={(value) => value.toFixed(2)} onChange={setOmega} />
          </>
        ) : (
          <>
            <Slider label={<>Quantum number <i>n</i></>} min={1} max={5} value={principal} onChange={setPrincipal} />
            <Slider
              label={<>Angular number <i>l</i></>}
              min={0}
              max={Math.max(1, principal - 1)}
              disabled={principal === 1}
              value={angular}
              format={(value) => `${value} (${ORBITAL_LETTERS[value]})`}
              onChange={setAngular}
            />
          </>
        )}
      </ControlBar>
      <Readout variant="inline" className="text-base tabular-nums">
        {model.readout.map(([label, value]) => (
          <Readout.Value key={label} label={label} value={value} />
        ))}
      </Readout>
    </div>
  );
}
