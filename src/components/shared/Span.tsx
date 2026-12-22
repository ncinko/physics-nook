interface SpanProps {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

/** A line with an arrowhead at each end, for marking a length inside an SVG plot. */
export function Span({ x1, y1, x2, y2, color }: SpanProps) {
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  return (
    <g fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <path d="M 6 -5 L 0 0 L 6 5" transform={`translate(${x1} ${y1}) rotate(${angle})`} />
      <path d="M -6 -5 L 0 0 L -6 5" transform={`translate(${x2} ${y2}) rotate(${angle})`} />
    </g>
  );
}
