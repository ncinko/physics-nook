import type { ReactNode } from 'react';

export interface PlotLegendItem {
  label: ReactNode;
  color: string;
  dashed?: boolean;
  thick?: boolean;
}

/** Names the lines in a plot, in a row under it that wraps on a phone. */
export function PlotLegend({ items, className = '' }: { items: PlotLegendItem[]; className?: string }) {
  return (
    <div className={`type-supporting flex flex-wrap gap-x-5 gap-y-1 ${className}`.trim()}>
      {items.map(({ label, color, dashed, thick }, index) => (
        <span key={index} className="inline-flex items-center gap-2">
          <svg width="28" height="6" aria-hidden="true">
            <line x1="0" x2="28" y1="3" y2="3" stroke={color} strokeWidth={thick ? 4 : 2.5} strokeDasharray={dashed ? '7 5' : undefined} />
          </svg>
          {label}
        </span>
      ))}
    </div>
  );
}
