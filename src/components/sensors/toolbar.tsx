import type { ComponentProps, ReactNode } from 'react';

/** Quiet toolbar control: text until hovered, so only Collect stands out. */
export const toolClass =
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] border border-transparent px-2 py-1 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--sim-bg)] aria-expanded:bg-[var(--sim-bg)] aria-pressed:border-[var(--accent-blue)] aria-pressed:text-[var(--accent-blue)] disabled:cursor-default disabled:opacity-45 disabled:hover:bg-transparent';

export function ToolButton({ className = '', ...rest }: ComponentProps<'button'>) {
  return <button type="button" className={`${toolClass} ${className}`.trim()} {...rest} />;
}

export const inputClass =
  'rounded-[calc(var(--radius-control)-0.125rem)] border border-[var(--grid-line)] bg-[var(--surface-plot)] px-2 py-1 text-sm tabular-nums text-[var(--text-primary)]';

interface PickProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  className?: string;
  /** Names it for the guided lab. */
  part?: string;
}

/** A drop-down named by its row, not by a visible label of its own. */
export function Pick({ label, value, onChange, options, className = '', part }: PickProps) {
  return (
    <select
      aria-label={label}
      data-lab-part={part}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`${inputClass} ${className}`.trim()}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/** One line of a settings panel: its name on the left, the control on the right. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="font-semibold">{label}</span>
      {children}
    </div>
  );
}
