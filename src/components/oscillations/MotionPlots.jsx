import React from 'react';
import { usePlotWidth } from '../shared/usePlotWidth';

const MARGIN = { left: 44, right: 14, top: 10, bottom: 40 };
const PANE_GAP = 14;

/**
 * Graphs that share one time axis, stacked so that the same moment lines up in each.
 *
 * Each pane is `{ key, label, color, range, points, levels, showLatest }`: `points` are
 * `[time, value]` pairs, `range` is the value at the top edge (and minus it at the bottom),
 * and `levels` are `{ value, label }` lines to draw across.
 */
export function MotionPlots({ panes, start = 0, duration, paneHeight = 112, ariaLabel }) {
  const [plotRef, width] = usePlotWidth(260, 960);
  const height = MARGIN.top + panes.length * paneHeight + (panes.length - 1) * PANE_GAP + MARGIN.bottom;
  const toX = (time) => MARGIN.left + ((time - start) / duration) * (width - MARGIN.left - MARGIN.right);
  const step = duration > 6 ? 2 : 1;
  const ticks = [];
  for (let time = Math.ceil(start / step) * step; time <= start + duration + 1e-9; time += step) ticks.push(time);
  const axisY = height - MARGIN.bottom;

  return (
    <div ref={plotRef}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
        role="img"
        aria-label={ariaLabel}
        fontSize="13"
      >
        {ticks.map((time) => (
          <g key={time}>
            <line x1={toX(time)} x2={toX(time)} y1={MARGIN.top} y2={axisY} stroke="var(--grid-line)" opacity="0.6" />
            <text x={toX(time)} y={axisY + 16} textAnchor="middle" fill="var(--text-muted)">{time}</text>
          </g>
        ))}
        <text x={(MARGIN.left + width - MARGIN.right) / 2} y={height - 8} textAnchor="middle" fill="var(--text-muted)">
          Time <tspan fontStyle="italic">t</tspan> (s)
        </text>

        {panes.map((pane, index) => {
          const top = MARGIN.top + index * (paneHeight + PANE_GAP);
          const middle = top + paneHeight / 2;
          const toY = (value) => middle - (value / pane.range) * (paneHeight / 2);
          const path = pane.points
            .map(([time, value], point) => `${point === 0 ? 'M' : 'L'} ${toX(time).toFixed(1)} ${toY(value).toFixed(1)}`)
            .join(' ');
          const latest = pane.points[pane.points.length - 1];

          return (
            <g key={pane.key}>
              <line x1={MARGIN.left} x2={width - MARGIN.right} y1={middle} y2={middle} stroke="var(--text-muted)" opacity="0.7" />
              <text x={MARGIN.left - 8} y={middle + 4} textAnchor="end" fill="var(--text-muted)">0</text>
              {pane.levels?.map((level) => (
                <g key={level.value}>
                  <line
                    x1={MARGIN.left}
                    x2={width - MARGIN.right}
                    y1={toY(level.value)}
                    y2={toY(level.value)}
                    stroke={pane.color}
                    strokeDasharray="5 6"
                    opacity="0.6"
                  />
                  {/* A label this close to the axis would sit on top of its zero. */}
                  {Math.abs(toY(level.value) - middle) > 13 ? (
                    <text x={MARGIN.left - 8} y={toY(level.value) + 4} textAnchor="end" fill={pane.color}>{level.label}</text>
                  ) : null}
                </g>
              ))}
              <path d={path} fill="none" stroke={pane.color} strokeWidth="3" strokeLinejoin="round" />
              {pane.showLatest && latest ? <circle cx={toX(latest[0])} cy={toY(latest[1])} r="5" fill={pane.color} /> : null}
              <text x={MARGIN.left + 6} y={top + 13} fill={pane.color} fontWeight="600">{pane.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
