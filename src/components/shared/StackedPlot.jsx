import React, { useId } from 'react';
import { usePlotWidth } from './usePlotWidth';

const MARGIN = { top: 8, right: 12, bottom: 40, left: 12 };
const GAP = 12;

/** An SVG path through `samples`, given how to place one sample. */
export const curvePath = (samples, toX, toY) =>
  samples
    .map((sample, index) => `${index === 0 ? 'M' : 'L'}${toX(sample).toFixed(1)} ${toY(sample).toFixed(1)}`)
    .join('');

/** A filled curve with its outline, the site's way of drawing a probability density. */
export function DensityCurve({ samples, toX, toY, bottom, color = 'var(--accent-blue)' }) {
  if (samples.length === 0) return null;
  const outline = curvePath(samples, toX, toY);
  const first = toX(samples[0]).toFixed(1);
  const last = toX(samples[samples.length - 1]).toFixed(1);
  return (
    <>
      <path d={`${outline}L${last} ${bottom}L${first} ${bottom}Z`} fill={color} opacity="0.18" />
      <path d={outline} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
    </>
  );
}

/**
 * Graphs stacked over one shared position axis, such as a wavefunction above its
 * probability density. Each pane draws itself from the scales it is given:
 * `panes` is a list of { key, label, labelAt, height, draw({ toX, top, bottom, middle, left, right }) }.
 * `labelAt` moves a label from the left corner to just right of that x value.
 */
export function StackedPlot({ xMin, xMax, ticks = [], xLabel, panes, ariaLabel, maxWidth = 760 }) {
  const [ref, width] = usePlotWidth(280, maxWidth);
  const clipId = useId();
  const left = MARGIN.left;
  const right = width - MARGIN.right;
  const toX = (x) => left + ((x - xMin) / (xMax - xMin)) * (right - left);

  let cursor = MARGIN.top;
  const placed = panes.map((pane) => {
    const top = cursor;
    cursor += pane.height + GAP;
    return { ...pane, top, bottom: top + pane.height, middle: top + pane.height / 2 };
  });
  const axisY = cursor - GAP;
  const height = axisY + MARGIN.bottom;

  return (
    <div ref={ref}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
        role="img"
        aria-label={ariaLabel}
        fontSize="13"
      >
        {placed.map((pane, index) => (
          <g key={pane.key}>
            <clipPath id={`${clipId}-${pane.key}`}>
              <rect x={left} y={pane.top} width={right - left} height={pane.height + 1} />
            </clipPath>
            <g clipPath={`url(#${clipId}-${pane.key})`}>{pane.draw({ ...pane, toX, left, right })}</g>
            {index < placed.length - 1 ? (
              <line x1={left} x2={right} y1={pane.bottom + GAP / 2} y2={pane.bottom + GAP / 2} stroke="var(--grid-line)" />
            ) : null}
            {pane.label ? (
              <text x={pane.labelAt === undefined ? left + 4 : toX(pane.labelAt) + 8} y={pane.top + 14} fill="var(--text-primary)" fontWeight="600">{pane.label}</text>
            ) : null}
          </g>
        ))}
        <line x1={left} x2={right} y1={axisY} y2={axisY} stroke="var(--text-muted)" />
        {ticks.map(({ value, label = value }) => {
          const x = toX(value);
          return (
            <g key={value}>
              <line x1={x} x2={x} y1={axisY} y2={axisY + 4} stroke="var(--text-muted)" />
              <text x={x} y={axisY + 17} fill="var(--text-muted)" textAnchor={x < left + 8 ? 'start' : x > right - 8 ? 'end' : 'middle'}>
                {label}
              </text>
            </g>
          );
        })}
        <text x={(left + right) / 2} y={height - 7} textAnchor="middle" fill="var(--text-muted)">{xLabel}</text>
      </svg>
    </div>
  );
}
