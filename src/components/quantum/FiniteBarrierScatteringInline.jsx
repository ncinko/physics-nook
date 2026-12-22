import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildAbsorbingMask1D,
  buildSquareBarrier1D,
  cloneComplexField,
  createGaussianPacket1D,
  probabilityInRegion1D,
  splitStep1D,
  totalProbability1D,
} from '../../lib/quantum/timeEvolution';
import { Button, ControlBar, PlayButton, Slider } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { StackedPlot } from '../shared/StackedPlot';
import { WavefunctionParts, wavefunctionPanes } from './WavefunctionPanes';

const COUNT = 1024;
const X_MIN = -12;
const X_MAX = 12;
const BARRIER_FROM = 0;
const BARRIER_TO = 0.75;
const DT = 0.004;
const ENERGY_AXIS_MAX = 11;
// Past this much loss at the edges, a packet is leaving the picture and the run is over.
const EDGE_LOSS = 0.02;
const TICKS = [-10, -5, 0, 5, 10].map((value) => ({ value, label: String(value).replace('-', '−') }));

const buildScenario = ({ barrierHeight, momentum, packetWidth }) => {
  const field = createGaussianPacket1D({ count: COUNT, xMin: X_MIN, xMax: X_MAX, x0: -6.4, sigma: packetWidth, k0: momentum });
  return {
    field,
    potential: buildSquareBarrier1D(COUNT, field.xMin, field.dx, BARRIER_FROM, BARRIER_TO, barrierHeight),
    absorber: buildAbsorbingMask1D(COUNT, 72, 0.08),
    maxProbability: 1 / (Math.sqrt(2 * Math.PI) * packetWidth),
  };
};

const makeSnapshot = (field) => {
  const samples = [];
  for (let index = 0; index < field.count; index += 2) {
    const re = field.re[index];
    const im = field.im[index];
    samples.push({ x: field.xMin + index * field.dx, re, im, probability: re * re + im * im });
  }
  return {
    samples,
    left: probabilityInRegion1D(field, X_MIN, BARRIER_FROM),
    right: probabilityInRegion1D(field, BARRIER_TO, X_MAX),
    finished: totalProbability1D(field) < 1 - EDGE_LOSS,
  };
};

export default function FiniteBarrierScatteringInline() {
  const [barrierHeight, setBarrierHeight] = useState(6.8);
  const [momentum, setMomentum] = useState(3.25);
  const [packetWidth, setPacketWidth] = useState(0.62);
  const [speed, setSpeed] = useState(4);
  const [isPlaying, setIsPlaying] = useState(false);
  const [parts, setParts] = useState({ re: true, im: false });
  const fieldRef = useRef();

  const scenario = useMemo(
    () => buildScenario({ barrierHeight, momentum, packetWidth }),
    [barrierHeight, momentum, packetWidth],
  );
  const [snapshot, setSnapshot] = useState(() => makeSnapshot(scenario.field));

  const reset = useCallback(() => {
    fieldRef.current = cloneComplexField(scenario.field);
    setSnapshot(makeSnapshot(fieldRef.current));
  }, [scenario]);

  useEffect(reset, [reset]);

  const step = useCallback(
    (steps) => {
      for (let index = 0; index < steps; index += 1) {
        splitStep1D(fieldRef.current, scenario.potential, { absorber: scenario.absorber, dt: DT });
      }
      const next = makeSnapshot(fieldRef.current);
      setSnapshot(next);
      if (next.finished) setIsPlaying(false);
    },
    [scenario],
  );

  useEffect(() => {
    if (!isPlaying) return undefined;
    let frame = requestAnimationFrame(function animate() {
      step(speed);
      frame = requestAnimationFrame(animate);
    });
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, speed, step]);

  const togglePlay = () => {
    if (!isPlaying && snapshot.finished) reset();
    setIsPlaying(!isPlaying);
  };

  // A narrow packet holds a range of momenta, which adds to its average energy.
  const energy = (momentum * momentum) / 2 + 1 / (8 * packetWidth * packetWidth);
  const percent = (value) => `${(100 * value).toFixed(0)}%`;

  return (
    <section className="not-prose my-8 text-[var(--text-primary)]">
      <StackedPlot
        xMin={X_MIN}
        xMax={X_MAX}
        ticks={TICKS}
        xLabel={<>Position <tspan fontStyle="italic">x</tspan></>}
        ariaLabel="A wave packet meeting a potential barrier"
        panes={wavefunctionPanes({
          samples: snapshot.samples,
          parts,
          maxAmplitude: Math.sqrt(scenario.maxProbability),
          maxProbability: scenario.maxProbability,
          behind: ({ key, toX, top, bottom, left, right }) => {
            const x = toX(BARRIER_FROM);
            const width = toX(BARRIER_TO) - x;
            if (key === 'psi') {
              return <rect x={x} y={top} width={width} height={bottom - top} fill="var(--text-muted)" opacity="0.18" />;
            }
            const toY = (value) => bottom - (value / ENERGY_AXIS_MAX) * (bottom - top - 8);
            return (
              <>
                <rect x={x} y={toY(barrierHeight)} width={width} height={bottom - toY(barrierHeight)} fill="var(--text-muted)" opacity="0.35" />
                <line x1={x} x2={x + width} y1={toY(barrierHeight)} y2={toY(barrierHeight)} stroke="var(--text-primary)" strokeWidth="2.5" />
                <text x={x + width + 6} y={Math.max(toY(barrierHeight) + 5, top + 12)} fill="var(--text-primary)">
                  <tspan fontStyle="italic">V</tspan><tspan dy="3" fontSize="10">0</tspan>
                </text>
                <line x1={left} x2={right} y1={toY(energy)} y2={toY(energy)} stroke="var(--accent-purple)" strokeWidth="2" strokeDasharray="7 6" />
                <text x={right - 4} y={toY(energy) - 6} textAnchor="end" fill="var(--accent-purple)" fontWeight="600">average energy</text>
              </>
            );
          },
        })}
      />
      <p className="type-supporting mt-2 mb-0">
        {barrierHeight > energy
          ? 'The barrier is higher than the packet’s average energy, yet part of it gets through. Some of that tunnels, and some is the packet’s faster waves passing over the top.'
          : 'The barrier is lower than the packet’s average energy, yet part of the packet still reflects.'}
      </p>
      <ControlBar align="start" className="mt-3">
        <PlayButton playing={isPlaying} onToggle={togglePlay} />
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setIsPlaying(false);
            step(24);
          }}
        >
          Step
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setIsPlaying(false);
            reset();
          }}
        >
          Reset
        </Button>
        <WavefunctionParts parts={parts} onChange={setParts} />
      </ControlBar>
      <ControlBar align="start" className="mt-3 gap-x-8">
        <Slider label={<>Barrier height <i>V</i><sub>0</sub></>} min={1} max={10} step={0.05} value={barrierHeight} format={(value) => value.toFixed(2)} onChange={setBarrierHeight} />
        <Slider label="Average momentum" min={2.2} max={4.3} step={0.01} value={momentum} format={(value) => value.toFixed(2)} onChange={setMomentum} />
        <Slider label="Packet width" min={0.45} max={1.05} step={0.01} value={packetWidth} format={(value) => value.toFixed(2)} onChange={setPacketWidth} />
        <Slider label="Speed" min={1} max={8} value={speed} format={(value) => `${value}×`} onChange={setSpeed} />
      </ControlBar>
      <Readout variant="inline" className="mt-3 text-base tabular-nums">
        <Readout.Group label="Chance of finding the particle">
          <Readout.Value label="left of the barrier" value={percent(snapshot.left)} />
          <Readout.Value label="right of it" value={percent(snapshot.right)} />
        </Readout.Group>
      </Readout>
    </section>
  );
}
