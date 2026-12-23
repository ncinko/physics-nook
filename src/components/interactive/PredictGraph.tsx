import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Button, ControlBar } from '../shared/InlineControls';
import { arrowKeyStep } from '../shared/KeyboardHandles';
import { PlotLegend } from '../shared/PlotLegend';
import { usePlotWidth } from '../shared/usePlotWidth';
import { prefersReducedMotion } from '../shared/useReducedMotion';

// Predict, then run: the reader sketches a graph by moving a few points, then the
// motion plays and draws the real curve over the sketch. The curve stays hidden
// until the reader has moved something, so there is always a guess to compare.

export const PREDICT_HEIGHT = 300;
export const PREDICT_TOP = 30;
export const PREDICT_BOTTOM = PREDICT_HEIGHT - 42;

const LEFT = 40;
const RIGHT = 14;
const SKETCH = 'var(--accent-blue)';

interface Curve {
  label: string;
  color: string;
  value: (t: number) => number;
}

interface PredictGraphProps {
  /** Name of the sketched quantity in plain words, such as "Velocity". */
  name: string;
  /** Its symbol for the vertical axis. */
  symbol: ReactNode;
  unit: string;
  yMin: number;
  yMax: number;
  yTicks: number[];
  /** How far one arrow key press moves a point. */
  yStep: number;
  /** Seconds of motion, and how much slower than real time to play it. */
  duration: number;
  slowdown?: number;
  tTicks: number[];
  /** Times at which the reader sets a point, evenly spaced. */
  times: number[];
  actual: Curve;
  /** A curve to work from, shown from the start. */
  given?: Curve;
  /** What the sketch got right or wrong. */
  describe: (sketch: readonly number[]) => string;
  /** The motion itself, drawn beside the graph. */
  scene: (t: number, running: boolean) => ReactNode;
}

/** A smooth curve through evenly spaced points. It is exact for lines and parabolas. */
function smoothPath(points: [number, number][]): string {
  const y = points.map((point) => point[1]);
  const last = y.length - 1;
  const slope = (i: number) => {
    if (i === 0) return (-3 * y[0]! + 4 * y[1]! - y[2]!) / 2;
    if (i === last) return (3 * y[last]! - 4 * y[last - 1]! + y[last - 2]!) / 2;
    return (y[i + 1]! - y[i - 1]!) / 2;
  };
  return points
    .map(([x, py], i) => {
      if (i === 0) return `M${x.toFixed(1)} ${py.toFixed(1)}`;
      const [x0, y0] = points[i - 1]!;
      const third = (x - x0) / 3;
      return `C${(x0 + third).toFixed(1)} ${(y0 + slope(i - 1) / 3).toFixed(1)} ${(x - third).toFixed(1)} ${(py - slope(i) / 3).toFixed(1)} ${x.toFixed(1)} ${py.toFixed(1)}`;
    })
    .join('');
}

const signed = (value: number) => String(value).replace('-', '−');

export function PredictGraph({
  name, symbol, unit, yMin, yMax, yTicks, yStep, duration, slowdown = 1, tTicks, times, actual, given, describe, scene,
}: PredictGraphProps) {
  const [sketch, setSketch] = useState(() => times.map(() => 0));
  const [moved, setMoved] = useState(false);
  const [phase, setPhase] = useState<'sketch' | 'running' | 'done'>('sketch');
  const [time, setTime] = useState(0);
  const [plotRef, width] = usePlotWidth(180, 620);
  const dragging = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const clipId = useId();

  const right = width - RIGHT;
  const toX = (t: number) => LEFT + (t / duration) * (right - LEFT);
  const toY = (value: number) => PREDICT_BOTTOM - ((value - yMin) / (yMax - yMin)) * (PREDICT_BOTTOM - PREDICT_TOP);
  const editing = phase === 'sketch';

  useEffect(() => {
    if (phase !== 'running') return undefined;
    let frame = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      start ??= now;
      const next = (now - start) / 1000 / slowdown;
      if (next >= duration) {
        setTime(duration);
        setPhase('done');
        return;
      }
      setTime(next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, duration, slowdown]);

  const setPoint = (index: number, value: number) => {
    const kept = Math.max(yMin, Math.min(yMax, Math.round(value / yStep) * yStep));
    setSketch((current) => current.map((old, i) => (i === index ? kept : old)));
    setMoved(true);
  };

  const valueAt = (event: PointerEvent<SVGGElement>) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const y = ((event.clientY - rect.top) / rect.height) * PREDICT_HEIGHT;
    return yMin + ((PREDICT_BOTTOM - y) / (PREDICT_BOTTOM - PREDICT_TOP)) * (yMax - yMin);
  };

  const handleKey = (event: KeyboardEvent<SVGGElement>, index: number) => {
    const step = arrowKeyStep(event);
    if (step && editing) setPoint(index, sketch[index]! + (step.x + step.y) * yStep);
  };

  const run = () => {
    if (prefersReducedMotion()) {
      setTime(duration);
      setPhase('done');
    } else {
      setTime(0);
      setPhase('running');
    }
  };

  const edit = () => {
    setTime(0);
    setPhase('sketch');
  };

  const trace = (value: (t: number) => number, until: number) => {
    const steps = 60;
    return Array.from({ length: steps + 1 }, (_, i) => (until * i) / steps)
      .map((t, i) => `${i === 0 ? 'M' : 'L'}${toX(t).toFixed(1)} ${toY(value(t)).toFixed(1)}`)
      .join('');
  };

  return (
    <div className="not-prose mx-auto my-8 w-full max-w-[720px] text-[var(--text-primary)]">
      {/* The scene keeps its drawn size so that its heights line up with the graph. */}
      <div className="grid grid-cols-[100px_minmax(0,1fr)] gap-x-3">
        <div>{scene(time, phase !== 'sketch')}</div>
        <div ref={plotRef}>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${width} ${PREDICT_HEIGHT}`}
            className="block h-auto w-full select-none"
            role="group"
            aria-label={`${name} against time. Move the ${times.length} points to sketch your prediction.`}
            fontSize="13"
          >
            <clipPath id={clipId}>
              <rect x={LEFT} y={PREDICT_TOP - 8} width={right - LEFT} height={PREDICT_BOTTOM - PREDICT_TOP + 10} />
            </clipPath>
            {yTicks.map((value) => (
              <g key={value}>
                <line x1={LEFT} x2={right} y1={toY(value)} y2={toY(value)} stroke={value === 0 ? 'var(--text-muted)' : 'var(--grid-line)'} />
                <text x={LEFT - 8} y={toY(value) + 4.5} textAnchor="end" fill="var(--text-muted)">{signed(value)}</text>
              </g>
            ))}
            {tTicks.map((t) => (
              <g key={t}>
                <line x1={toX(t)} x2={toX(t)} y1={PREDICT_TOP} y2={PREDICT_BOTTOM} stroke="var(--grid-line)" />
                <text x={toX(t)} y={PREDICT_BOTTOM + 18} textAnchor="middle" fill="var(--text-muted)">{t}</text>
              </g>
            ))}
            <text x={LEFT - 8} y={14} fill="var(--text-primary)" fontWeight="600">{symbol} ({unit})</text>
            <text x={right} y={PREDICT_HEIGHT - 6} textAnchor="end" fill="var(--text-muted)"><tspan fontStyle="italic">t</tspan> (s)</text>

            <g clipPath={`url(#${clipId})`} fill="none" strokeWidth="2.5">
              {given ? <path d={trace(given.value, duration)} stroke={given.color} /> : null}
              <path d={smoothPath(times.map((t, i) => [toX(t), toY(sketch[i]!)]))} stroke={SKETCH} strokeDasharray="7 5" opacity={moved ? 1 : 0.5} />
              {phase === 'sketch' ? null : <path d={trace(actual.value, time)} stroke={actual.color} strokeWidth="3.5" />}
            </g>
            {phase === 'running' && given ? <circle cx={toX(time)} cy={toY(given.value(time))} r="5" fill={given.color} /> : null}
            {phase === 'running' ? <circle cx={toX(time)} cy={toY(actual.value(time))} r="6" fill={actual.color} /> : null}

            {times.map((t, index) => (
              <g
                key={t}
                role="slider"
                tabIndex={editing ? 0 : -1}
                aria-orientation="vertical"
                aria-label={`${name} at ${t} ${t === 1 ? 'second' : 'seconds'}`}
                aria-valuemin={yMin}
                aria-valuemax={yMax}
                aria-valuenow={sketch[index]}
                aria-valuetext={`${signed(sketch[index]!)} ${unit}`}
                aria-disabled={!editing}
                className={`group outline-none ${editing ? 'cursor-ns-resize touch-none' : ''}`}
                onKeyDown={(event) => handleKey(event, index)}
                onPointerDown={(event) => {
                  if (!editing) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  dragging.current = index;
                }}
                onPointerMove={(event) => {
                  if (dragging.current === index) setPoint(index, valueAt(event));
                }}
                onPointerUp={() => (dragging.current = null)}
                onPointerCancel={() => (dragging.current = null)}
              >
                <circle cx={toX(t)} cy={toY(sketch[index]!)} r="22" fill="transparent" />
                <circle cx={toX(t)} cy={toY(sketch[index]!)} r="13" fill="none" stroke={SKETCH} strokeWidth="2.5" className="opacity-0 group-focus-visible:opacity-100" />
                <circle cx={toX(t)} cy={toY(sketch[index]!)} r={editing ? 7.5 : 4.5} fill={SKETCH} />
              </g>
            ))}
          </svg>
        </div>
      </div>

      <PlotLegend
        className="mt-2 justify-center"
        items={[
          { label: 'your sketch', color: SKETCH, dashed: true },
          ...(given ? [{ label: given.label, color: given.color }] : []),
          ...(phase === 'sketch' ? [] : [{ label: actual.label, color: actual.color }]),
        ]}
      />

      <ControlBar className="mt-4">
        <Button type="button" onClick={run} disabled={!moved || phase === 'running'}>
          {phase === 'done' ? 'Run again' : 'Run'}
        </Button>
        {editing ? null : (
          <Button type="button" variant="secondary" onClick={edit}>Change my sketch</Button>
        )}
      </ControlBar>

      <p role="status" className="mx-auto mt-3 mb-0 min-h-[3.2em] max-w-[36rem] text-center text-sm leading-relaxed">
        {phase === 'done' ? describe(sketch) : moved ? '' : 'Move the blue points to make your prediction.'}
      </p>
    </div>
  );
}
