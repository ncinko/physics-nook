import React, { useEffect, useState } from 'react';
import { PlayButton } from '../shared/InlineControls';
import { usePlotWidth } from '../shared/usePlotWidth';
import { useAutoplay } from '../shared/useReducedMotion';

const HEIGHT = 210;
const MARGIN = 20;
const REST_Y = 122;
const ARROW_Y = 22;

const DOMAIN_LENGTH = 10;
const WAVELENGTH = 2.8;
const FREQUENCY = 0.44;
const TRANSVERSE_PX = 44;
// Small enough that no particle overtakes its neighbor, even at phone width.
const LONGITUDINAL_M = 0.36;

const ROWS = [-45, -15, 15, 45];
const TRACKED_ROW = 1;

const phaseAt = (x, time) => 2 * Math.PI * (x / WAVELENGTH - FREQUENCY * time);

function MotionPlot({ mode, time }) {
  const [plotRef, width] = usePlotWidth(260, 560);
  const isTransverse = mode === 'transverse';
  const pxPerMeter = (width - 2 * MARGIN) / DOMAIN_LENGTH;
  const toX = (x) => MARGIN + x * pxPerMeter;
  const gaps = isTransverse ? 22 : 24;
  const tracked = gaps / 2;
  const height = (x) => REST_Y - TRANSVERSE_PX * Math.sin(phaseAt(x, time));
  const columns = Array.from({ length: gaps + 1 }, (_, index) => (index / gaps) * DOMAIN_LENGTH);
  const curve = Array.from({ length: 181 }, (_, index) => {
    const x = (index / 180) * DOMAIN_LENGTH;
    return `${index === 0 ? 'M' : 'L'} ${toX(x).toFixed(1)} ${height(x).toFixed(1)}`;
  }).join(' ');

  // Particles crowd together where the displacement falls fastest with x.
  const firstCompression = (WAVELENGTH * (FREQUENCY * time + 0.25)) % WAVELENGTH;
  const compressions = Array.from({ length: 4 }, (_, index) => firstCompression + index * WAVELENGTH)
    .filter((x) => x <= DOMAIN_LENGTH);
  const bandWidth = 0.24 * WAVELENGTH * pxPerMeter;

  const dot = (key, cx, cy, isTracked) => (
    <circle key={key} cx={cx} cy={cy} r={isTracked ? 7 : 4} fill={isTracked ? 'var(--accent-red)' : 'var(--text-primary)'} />
  );

  return (
    <figure className="m-0 min-w-0">
      <figcaption className="type-title mb-2">{isTransverse ? 'Transverse' : 'Longitudinal'}</figcaption>
      <div ref={plotRef}>
        <svg
          viewBox={`0 0 ${width} ${HEIGHT}`}
          className="block h-auto w-full rounded-[var(--radius-control)] bg-[var(--surface-plot)]"
          role="img"
          aria-label={
            isTransverse
              ? 'A wave traveling right while one marked particle moves up and down'
              : 'A wave traveling right while one marked particle moves left and right'
          }
        >
          <g fill="none" stroke="var(--text-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={`M ${MARGIN} ${ARROW_Y} h 64 m -7 -5 l 7 5 l -7 5`} />
          </g>
          <text x={MARGIN + 74} y={ARROW_Y + 5} fill="var(--text-muted)" fontSize="14">wave</text>

          {isTransverse ? (
            <>
              <line x1={MARGIN} x2={width - MARGIN} y1={REST_Y} y2={REST_Y} stroke="var(--text-muted)" strokeDasharray="6 6" opacity="0.6" />
              <path d={curve} fill="none" stroke="var(--accent-blue)" strokeWidth="3" strokeLinejoin="round" />
              {columns.map((x, index) => dot(index, toX(x), height(x), index === tracked))}
            </>
          ) : (
            <>
              {compressions.map((x, index) => (
                <rect
                  key={index}
                  x={toX(x) - bandWidth / 2}
                  y={REST_Y - 64}
                  width={bandWidth}
                  height="128"
                  fill="var(--accent-blue)"
                  opacity="0.16"
                />
              ))}
              {columns.map((x, index) =>
                ROWS.map((offset, row) =>
                  dot(
                    `${index}-${row}`,
                    toX(x + LONGITUDINAL_M * Math.cos(phaseAt(x, time))),
                    REST_Y + offset,
                    index === tracked && row === TRACKED_ROW,
                  ),
                ),
              )}
            </>
          )}
        </svg>
      </div>
    </figure>
  );
}

export default function WaveMotionComparison() {
  const [time, setTime] = useState(0);
  const [isPlaying, setIsPlaying] = useAutoplay();

  useEffect(() => {
    if (!isPlaying) return undefined;
    let last;
    let frame = requestAnimationFrame(function tick(now) {
      const dt = Math.min((now - (last ?? now)) / 1000, 0.04);
      last = now;
      setTime((current) => current + dt);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [isPlaying]);

  return (
    <div className="text-[var(--text-primary)]" style={{ overflowAnchor: 'none' }}>
      <div className="grid gap-6 lg:grid-cols-2">
        <MotionPlot mode="transverse" time={time} />
        <MotionPlot mode="longitudinal" time={time} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="type-supporting m-0">
          Both waves travel to the right. Follow the red particle in each. The shaded bands are compressions.
        </p>
        <PlayButton playing={isPlaying} onToggle={() => setIsPlaying((playing) => !playing)} />
      </div>
    </div>
  );
}
