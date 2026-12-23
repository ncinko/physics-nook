interface ArrowProps {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width?: number;
}

/** A vector inside an SVG scene. It ends exactly at (x2, y2) and disappears when it has no length. */
export function Arrow({ x1, y1, x2, y2, color, width = 4 }: ArrowProps) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length < 2) return null;
  const head = Math.min(width * 3.2, length);
  const half = head * 0.45;
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;

  return (
    <g transform={`translate(${x1} ${y1}) rotate(${angle})`}>
      <line x1="0" x2={length - head} y1="0" y2="0" stroke={color} strokeWidth={width} />
      <path d={`M ${length} 0 L ${length - head} ${-half} L ${length - head} ${half} Z`} fill={color} />
    </g>
  );
}
