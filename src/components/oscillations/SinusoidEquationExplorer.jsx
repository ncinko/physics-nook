import React, { useState } from 'react';
import { ControlBar, Slider } from '../shared/InlineControls';
import { Readout } from '../shared/Readout';
import { MotionPlots } from './MotionPlots';

const DURATION = 8;
const TIMES = Array.from({ length: 241 }, (_, index) => (index / 240) * DURATION);
const fixed = (value) => value.toFixed(2);

export default function SinusoidEquationExplorer() {
  const [amplitude, setAmplitude] = useState(1.5);
  const [omega, setOmega] = useState(2);
  const [phase, setPhase] = useState(0);

  const topSpeed = amplitude * omega;

  return (
    <div className="not-prose my-8 text-[var(--text-primary)]">
      <MotionPlots
        duration={DURATION}
        paneHeight={132}
        ariaLabel="Position and velocity against time for the chosen amplitude, angular frequency and phase"
        panes={[
          {
            key: 'position',
            label: <><tspan fontStyle="italic">x</tspan>(<tspan fontStyle="italic">t</tspan>) in m</>,
            color: 'var(--accent-blue)',
            range: 2.8,
            points: TIMES.map((t) => [t, amplitude * Math.cos(omega * t + phase)]),
            levels: [
              { value: amplitude, label: <tspan fontStyle="italic">A</tspan> },
              { value: -amplitude, label: <>−<tspan fontStyle="italic">A</tspan></> },
            ],
          },
          {
            key: 'velocity',
            label: <><tspan fontStyle="italic">v</tspan>(<tspan fontStyle="italic">t</tspan>) in m/s</>,
            color: 'var(--accent-green)',
            range: 8.6,
            points: TIMES.map((t) => [t, -topSpeed * Math.sin(omega * t + phase)]),
            levels: [
              { value: topSpeed, label: <tspan fontStyle="italic">Aω</tspan> },
              { value: -topSpeed, label: <>−<tspan fontStyle="italic">Aω</tspan></> },
            ],
          },
        ]}
      />
      <ControlBar align="start" className="mt-4 gap-x-8">
        <Slider label={<>Amplitude <i>A</i></>} unit="m" min={0.4} max={2.4} step={0.05} value={amplitude} format={fixed} onChange={setAmplitude} />
        <Slider label={<>Angular frequency <i>ω</i></>} unit="rad/s" min={0.4} max={3.2} step={0.05} value={omega} format={fixed} onChange={setOmega} />
        <Slider label={<>Phase <i>φ</i></>} unit="rad" min={-3.15} max={3.15} step={0.05} value={phase} format={fixed} onChange={setPhase} />
      </ControlBar>
      <Readout variant="inline" className="mt-3 text-base">
        <Readout.Value label={<>Period <i>T</i> = 2π/<i>ω</i></>} value={fixed((2 * Math.PI) / omega)} unit="s" />
        <Readout.Value label={<>Top speed <i>Aω</i></>} value={fixed(topSpeed)} unit="m/s" />
      </Readout>
    </div>
  );
}
