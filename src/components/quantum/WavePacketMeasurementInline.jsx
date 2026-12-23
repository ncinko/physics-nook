import React, { useEffect, useMemo, useState } from 'react';
import { Button, ControlBar, Slider } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { DensityCurve, StackedPlot, curvePath } from '../shared/StackedPlot';

const SAMPLE_COUNT = 960;
const MAX_HITS = 2000;
const BIN_COUNT = 60;
// With only a few hits, bars would be tall spikes that say nothing about the pattern.
const MIN_HITS_FOR_BARS = 50;
const THIRD = 1 / 3;
const TICKS = [{ value: 0 }, { value: THIRD, label: '1/3' }, { value: 2 * THIRD, label: '2/3' }, { value: 1 }];

const integrate = (samples, valueOf) => samples.reduce((sum, sample) => sum + valueOf(sample), 0) / samples.length;

const buildState = ({ center, spread, cycles }) => {
  const raw = Array.from({ length: SAMPLE_COUNT }, (_, index) => {
    const x = (index + 0.5) / SAMPLE_COUNT;
    const envelope = Math.exp(-0.5 * ((x - center) / spread) ** 2);
    return { x, envelope, amplitude: envelope * Math.sin(2 * Math.PI * cycles * x) };
  });
  const scale = 1 / Math.sqrt(integrate(raw, ({ amplitude }) => amplitude * amplitude));
  let running = 0;
  const samples = raw.map(({ x, envelope, amplitude }) => {
    const probability = (scale * amplitude) ** 2;
    running += probability / SAMPLE_COUNT;
    return { x, envelope: scale * envelope, amplitude: scale * amplitude, probability, cumulative: running };
  });
  return {
    samples,
    maxAmplitude: scale,
    maxProbability: Math.max(...samples.map(({ probability }) => probability)),
    expectedPosition: integrate(samples, ({ x, probability }) => x * probability),
    middleThird: integrate(samples, ({ x, probability }) => (x > THIRD && x < 2 * THIRD ? probability : 0)),
  };
};

/** One position, drawn at random with the odds given by the probability density. */
const measure = (samples) => {
  const target = Math.random() * samples[samples.length - 1].cumulative;
  return samples.find(({ cumulative }) => cumulative >= target).x;
};

export default function WavePacketMeasurementInline() {
  const [center, setCenter] = useState(0.5);
  const [spread, setSpread] = useState(0.16);
  const [cycles, setCycles] = useState(5);
  const [hits, setHits] = useState([]);
  const state = useMemo(() => buildState({ center, spread, cycles }), [center, cycles, spread]);

  // Hits belong to the state that was measured.
  useEffect(() => setHits([]), [state]);

  const addHits = (count) =>
    setHits((current) => [...current, ...Array.from({ length: count }, () => measure(state.samples))].slice(-MAX_HITS));

  const bars = useMemo(() => {
    if (hits.length < MIN_HITS_FOR_BARS) return [];
    const counts = Array(BIN_COUNT).fill(0);
    hits.forEach((x) => (counts[Math.min(BIN_COUNT - 1, Math.floor(x * BIN_COUNT))] += 1));
    return counts.map((count) => (count * BIN_COUNT) / hits.length);
  }, [hits]);

  const panes = [
    {
      key: 'psi',
      label: <><tspan fontStyle="italic">ψ</tspan>(<tspan fontStyle="italic">x</tspan>)</>,
      height: 132,
      draw: ({ toX, top, bottom, middle, left, right }) => {
        const toY = (value) => middle - (value / state.maxAmplitude) * (bottom - top) * 0.44;
        const place = ({ x }) => toX(x);
        return (
          <>
            <line x1={left} x2={right} y1={middle} y2={middle} stroke="var(--text-muted)" opacity="0.6" />
            <g fill="none" stroke="var(--text-muted)" strokeWidth="1.5" strokeDasharray="6 6">
              <path d={curvePath(state.samples, place, ({ envelope }) => toY(envelope))} />
              <path d={curvePath(state.samples, place, ({ envelope }) => toY(-envelope))} />
            </g>
            <path d={curvePath(state.samples, place, ({ amplitude }) => toY(amplitude))} fill="none" stroke="var(--accent-red)" strokeWidth="2.5" />
          </>
        );
      },
    },
    {
      key: 'density',
      label: <>|<tspan fontStyle="italic">ψ</tspan>(<tspan fontStyle="italic">x</tspan>)|²</>,
      height: 176,
      draw: ({ toX, top, bottom }) => {
        const floor = bottom - 18;
        const toY = (value) => floor - (value / state.maxProbability) * (floor - top - 30);
        return (
          <>
            {bars.map((density, index) => (
              <rect
                key={index}
                x={toX(index / BIN_COUNT) + 0.5}
                width={toX(1 / BIN_COUNT) - toX(0) - 1}
                y={toY(density)}
                height={floor - toY(density)}
                fill="var(--accent-green)"
                opacity="0.55"
              />
            ))}
            <DensityCurve samples={state.samples} toX={({ x }) => toX(x)} toY={({ probability }) => toY(probability)} bottom={floor} />
            <path
              d={hits.map((x) => `M${toX(x).toFixed(1)} ${floor + 3}V${bottom - 3}`).join('')}
              stroke="var(--accent-green)"
              strokeWidth="2"
              opacity={hits.length > 200 ? 0.35 : 0.8}
            />
          </>
        );
      },
    },
  ];

  return (
    <section className="not-prose my-8 text-[var(--text-primary)]">
      <StackedPlot
        xMin={0}
        xMax={1}
        ticks={TICKS}
        xLabel={<>Position <tspan fontStyle="italic">x</tspan></>}
        ariaLabel={`A wave packet above its probability density, with ${hits.length} measured positions`}
        panes={panes}
      />
      <p className="type-supporting mt-2 mb-0">
        {hits.length === 0
          ? 'Measure the position. Each measurement gives one definite place, drawn as a green mark.'
          : hits.length < MIN_HITS_FOR_BARS
            ? 'One measurement is hard to predict. Keep going and a pattern appears.'
            : 'The green bars count the measurements in each strip. They settle toward the blue curve.'}
      </p>
      <ControlBar align="start" className="mt-3">
        <Button type="button" onClick={() => addHits(1)}>Measure once</Button>
        <Button type="button" variant="secondary" onClick={() => addHits(100)}>Measure 100 times</Button>
        <Button type="button" variant="secondary" disabled={hits.length === 0} onClick={() => setHits([])}>Clear</Button>
      </ControlBar>
      <ControlBar align="start" className="mt-3 gap-x-8">
        <Slider label={<>Center <i>x</i><sub>0</sub></>} min={0.2} max={0.8} step={0.01} value={center} format={(value) => value.toFixed(2)} onChange={setCenter} />
        <Slider label={<>Width <i>σ</i></>} min={0.08} max={0.28} step={0.01} value={spread} format={(value) => value.toFixed(2)} onChange={setSpread} />
        <Slider
          label={<>Wave number <i>k</i></>}
          min={2}
          max={8}
          value={cycles}
          format={(value) => (2 * Math.PI * value).toFixed(1)}
          onChange={setCycles}
        />
      </ControlBar>
      <Readout variant="inline" className="mt-3 text-base tabular-nums">
        <Readout.Value label="Average position" value={state.expectedPosition.toFixed(3)} />
        <Readout.Value label="Chance of landing in the middle third" value={`${(100 * state.middleThird).toFixed(0)}%`} />
        <Readout.Value label="Measurements" value={hits.length} />
      </Readout>
    </section>
  );
}
