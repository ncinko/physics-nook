import { useRef, type ReactNode, type RefObject } from 'react';

import { LINE_Y, STAGE_H, STAGE_W } from '../../../lib/home/stage';
import { useSharpLine } from '../homeSimHooks';

/** The ink line. Its thickness stays the same however wide the picture is drawn. */
export const INK = {
  fill: 'none',
  stroke: 'var(--text-primary)',
  strokeWidth: 2,
  strokeLinejoin: 'round',
  vectorEffect: 'non-scaling-stroke',
} as const;

// Just past the picture's edges, so no gap shows where two pictures meet.
const LEFT = -1;
const RIGHT = STAGE_W + 1;
export const FLAT_LINE = `M${LEFT} ${LINE_Y}H${RIGHT}`;

/** The line on both sides of a part, from x = `from` to x = `to`, that a picture draws itself. */
export const lineAround = (from: number, to: number) => `M${LEFT} ${LINE_Y}H${from}M${to} ${LINE_Y}H${RIGHT}`;

interface StationProps {
  /** What the picture is and what it does, for a reader who can't see it. */
  label: string;
  stage?: RefObject<SVGSVGElement | null>;
  /** The level parts of the line. They snap to whole pixels, so the joins don't show. */
  line?: string | null;
  children?: ReactNode;
}

/** The frame every home page picture shares: its size, and the line running through it. */
export function Station({ label, stage, line = FLAT_LINE, children }: StationProps) {
  const own = useRef<SVGSVGElement>(null);
  const frame = stage ?? own;
  useSharpLine(frame, INK.strokeWidth);
  return (
    <svg
      ref={frame}
      viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
      role="group"
      aria-label={label}
      className="block w-full touch-manipulation overflow-visible select-none"
    >
      {/* Shown only at the ends of a row, where they carry the line to the screen edge. */}
      <path className="home-line-lead-in" d={`M-2000 ${LINE_Y}H0`} {...INK} shapeRendering="crispEdges" />
      <path className="home-line-lead-out" d={`M${STAGE_W} ${LINE_Y}H${STAGE_W + 2000}`} {...INK} shapeRendering="crispEdges" />
      {line ? <path d={line} {...INK} shapeRendering="crispEdges" /> : null}
      {children}
    </svg>
  );
}

/** A focus ring for a handle inside a `group` that takes keyboard focus. */
export function FocusRing({ cx = 0, cy = 0, r, pixel }: { cx?: number; cy?: number; r: number; pixel: number }) {
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r * pixel}
      fill="none"
      stroke="var(--accent-blue)"
      strokeWidth={2.5}
      vectorEffect="non-scaling-stroke"
      className="pointer-events-none opacity-0 group-focus-visible:opacity-100"
    />
  );
}
