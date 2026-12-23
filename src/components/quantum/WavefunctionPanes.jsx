import React from 'react';
import { Toggle } from '../shared/InlineControls';
import { DensityCurve, curvePath } from '../shared/StackedPlot';

const REAL = 'var(--accent-red)';
const IMAGINARY = 'var(--accent-green)';

/**
 * The two panes used for a moving packet: the parts of the wavefunction above, the
 * probability density below. Samples are { x, re, im, probability }. `behind` draws
 * under the curves in both panes, for things like a barrier.
 */
export function wavefunctionPanes({ samples, parts, maxAmplitude, maxProbability, behind }) {
  return [
    {
      key: 'psi',
      label: <><tspan fontStyle="italic">ψ</tspan>(<tspan fontStyle="italic">x</tspan>)</>,
      height: 132,
      draw: (pane) => {
        const toY = (value) => pane.middle - (value / maxAmplitude) * (pane.bottom - pane.top) * 0.44;
        return (
          <>
            {behind?.({ ...pane, key: 'psi' })}
            <line x1={pane.left} x2={pane.right} y1={pane.middle} y2={pane.middle} stroke="var(--text-muted)" opacity="0.6" />
            {parts.im ? (
              <path d={curvePath(samples, (s) => pane.toX(s.x), (s) => toY(s.im))} fill="none" stroke={IMAGINARY} strokeWidth="2" strokeDasharray="6 5" />
            ) : null}
            {parts.re ? (
              <path d={curvePath(samples, (s) => pane.toX(s.x), (s) => toY(s.re))} fill="none" stroke={REAL} strokeWidth="2" />
            ) : null}
          </>
        );
      },
    },
    {
      key: 'density',
      label: <>|<tspan fontStyle="italic">ψ</tspan>(<tspan fontStyle="italic">x</tspan>)|²</>,
      height: 150,
      draw: (pane) => (
        <>
          {behind?.({ ...pane, key: 'density' })}
          <DensityCurve
            samples={samples}
            toX={(s) => pane.toX(s.x)}
            toY={(s) => pane.bottom - (s.probability / maxProbability) * (pane.bottom - pane.top - 24)}
            bottom={pane.bottom}
          />
        </>
      ),
    },
  ];
}

const swatch = (color, dashed) => (
  <svg width="24" height="6" aria-hidden="true">
    <line x1="0" x2="24" y1="3" y2="3" stroke={color} strokeWidth="2.5" strokeDasharray={dashed ? '6 4' : undefined} />
  </svg>
);

/** Shows or hides the real and imaginary parts, and names their lines. */
export function WavefunctionParts({ parts, onChange }) {
  return (
    <>
      <Toggle
        label={<span className="inline-flex items-center gap-2">Real part {swatch(REAL)}</span>}
        checked={parts.re}
        onChange={(re) => onChange({ ...parts, re })}
      />
      <Toggle
        label={<span className="inline-flex items-center gap-2">Imaginary part {swatch(IMAGINARY, true)}</span>}
        checked={parts.im}
        onChange={(im) => onChange({ ...parts, im })}
      />
    </>
  );
}
