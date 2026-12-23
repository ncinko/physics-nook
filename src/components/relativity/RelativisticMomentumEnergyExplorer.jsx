import React, { useState } from 'react';
import { ControlBar, Slider } from '../shared/InlineControls';
import { PlotLegend } from '../shared/PlotLegend';
import { Readout } from '../shared/Readout';
import { StackedPlot, curvePath } from '../shared/StackedPlot';

const BETA_LIMIT = 0.95;
const MOMENTUM_RANGE = 3.4;
const ENERGY_RANGE = 3.8;
const RELATIVISTIC = 'var(--accent-blue)';
const CLASSICAL = 'var(--text-muted)';
const KINETIC = 'var(--accent-green)';

const gammaAt = (beta) => 1 / Math.sqrt(1 - beta * beta);
const BETAS = Array.from({ length: 401 }, (_, index) => ({ beta: -0.99 + (1.98 * index) / 400 }));
const signed = (value) => value.toFixed(2).replace('-', '−').replace('−0.00', '0.00');

const getNote = (beta) => {
  const speed = Math.abs(beta);
  if (speed < 0.005) return 'At rest there is no momentum and no kinetic energy, but the rest energy mc² remains.';
  if (speed < 0.3) return 'At low speed the relativistic and classical curves nearly overlap.';
  if (speed < 0.8) return 'The curves are separating. Reverse the velocity: momentum changes sign, energy does not.';
  return 'Close to the speed of light, a little more speed takes a great deal more energy.';
};

/** Momentum and energy against velocity, beside the classical formulas they replace. */
export default function RelativisticMomentumEnergyExplorer() {
  const [beta, setBeta] = useState(0.8);
  const gamma = gammaAt(beta);

  const drawPane = (pane, { toY, relativistic, classical }) => {
    const { toX, top, bottom } = pane;
    const place = ({ beta: b }) => toX(b);
    return (
      <>
        <path
          d={[-1, 1].map((limit) => `M${toX(limit)} ${top}V${bottom}`).join('')}
          stroke="var(--text-muted)"
          strokeDasharray="5 6"
        />
        <path d={curvePath(BETAS, place, ({ beta: b }) => toY(classical(b)))} fill="none" stroke={CLASSICAL} strokeWidth="2" strokeDasharray="7 5" />
        <path d={curvePath(BETAS, place, ({ beta: b }) => toY(relativistic(b)))} fill="none" stroke={RELATIVISTIC} strokeWidth="2.5" />
        <circle cx={toX(beta)} cy={toY(classical(beta))} r="4.5" fill={CLASSICAL} />
        <circle cx={toX(beta)} cy={toY(relativistic(beta))} r="6.5" fill={RELATIVISTIC} />
      </>
    );
  };

  const panes = [
    {
      key: 'momentum',
      labelAt: 0,
      label: <>Momentum <tspan fontStyle="italic">p</tspan>/<tspan fontStyle="italic">mc</tspan></>,
      height: 200,
      draw: (pane) => {
        const toY = (value) => pane.middle - (value / MOMENTUM_RANGE) * (pane.height / 2);
        return (
          <>
            <line x1={pane.left} x2={pane.right} y1={pane.middle} y2={pane.middle} stroke="var(--text-muted)" opacity="0.6" />
            <line x1={pane.toX(0)} x2={pane.toX(0)} y1={pane.top} y2={pane.bottom} stroke="var(--grid-line)" />
            {drawPane(pane, { toY, relativistic: (b) => gammaAt(b) * b, classical: (b) => b })}
          </>
        );
      },
    },
    {
      key: 'energy',
      labelAt: 0,
      label: <>Energy <tspan fontStyle="italic">E</tspan>/<tspan fontStyle="italic">mc</tspan>²</>,
      height: 200,
      draw: (pane) => {
        const toY = (value) => pane.bottom - (value / ENERGY_RANGE) * pane.height;
        const x = pane.toX(beta);
        return (
          <>
            <line x1={pane.toX(0)} x2={pane.toX(0)} y1={pane.top} y2={pane.bottom} stroke="var(--grid-line)" />
            <line x1={pane.left} x2={pane.right} y1={toY(1)} y2={toY(1)} stroke="var(--grid-line)" />
            <text x={pane.toX(0) + 8} y={toY(0.5) + 5} fill="var(--text-muted)">rest energy</text>
            <path d={`M${x} ${pane.bottom}V${toY(1)}`} stroke="var(--text-muted)" strokeWidth="5" />
            <path d={`M${x} ${toY(1)}V${toY(gamma)}`} stroke={KINETIC} strokeWidth="5" />
            {drawPane(pane, { toY, relativistic: gammaAt, classical: (b) => 1 + (b * b) / 2 })}
          </>
        );
      },
    },
  ];

  return (
    <div className="space-y-4 p-4 text-[var(--text-primary)] sm:p-6">
      <div>
        <StackedPlot
          xMin={-1.05}
          xMax={1.05}
          ticks={[-1, -0.5, 0, 0.5, 1].map((value) => ({ value, label: String(value).replace('-', '−') }))}
          xLabel={<>Velocity <tspan fontStyle="italic">β</tspan> = <tspan fontStyle="italic">v</tspan>/<tspan fontStyle="italic">c</tspan></>}
          ariaLabel={`Momentum and energy against velocity, marked at β = ${beta.toFixed(2)}`}
          panes={panes}
          maxWidth={1040}
        />
        <PlotLegend
          className="mt-2"
          items={[
            { label: 'relativistic', color: RELATIVISTIC },
            { label: 'classical', color: CLASSICAL, dashed: true },
            { label: 'kinetic energy', color: KINETIC, thick: true },
          ]}
        />
        <p className="type-supporting mt-2 mb-0">{getNote(beta)}</p>
      </div>
      <ControlBar align="start" className="gap-x-8">
        <Slider
          label={<>Velocity <i>β</i></>}
          min={-BETA_LIMIT}
          max={BETA_LIMIT}
          step={0.01}
          value={beta}
          format={signed}
          onChange={setBeta}
        />
        <Readout variant="inline" className="text-base tabular-nums">
          <Readout.Value label={<i>γ</i>} value={gamma.toFixed(2)} />
          <Readout.Value label={<><i>p</i>/<i>mc</i></>} value={signed(gamma * beta)} />
          <Readout.Value label={<><i>E</i>/<i>mc</i>²</>} value={gamma.toFixed(2)} />
          <Readout.Value label={<><i>K</i>/<i>mc</i>²</>} value={(gamma - 1).toFixed(2)} />
        </Readout>
      </ControlBar>
    </div>
  );
}
