import React, { useId, type ButtonHTMLAttributes, type ChangeEvent, type ReactNode, type SyntheticEvent } from 'react';
import { Pause, Play } from 'lucide-react';

// Themed control primitives for inline interactive islands. They keep the control
// row visually consistent across the site without imposing a heavy panel: a
// horizontal, wrapping bar of labelled sliders, toggles, and buttons. Native
// range/checkbox inputs inherit the theme accent color (see global.css).

interface ControlBarProps {
  children: ReactNode;
  align?: 'center' | 'start';
  className?: string;
}

export function ControlBar({ children, align = 'center', className = '' }: ControlBarProps) {
  const justify = align === 'center' ? 'justify-center' : 'justify-start';
  return (
    <div className={`flex flex-wrap items-center gap-x-5 gap-y-2 ${justify} text-[var(--text-primary)] ${className}`.trim()}>
      {children}
    </div>
  );
}

interface SliderProps {
  label: ReactNode;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
  /** Called once when the reader lets go, for a change that should not follow the drag. */
  onCommit?: (value: number) => void;
  step?: number;
  unit?: ReactNode;
  format?: (value: number) => string;
  disabled?: boolean;
  /** Values to mark along the track (a native datalist), e.g. thresholds. */
  ticks?: number[];
  /** Accessible name when the visible label is abbreviated. */
  ariaLabel?: string;
}

export function Slider({ label, min, max, value, onChange, onCommit, step = 1, unit, format, disabled = false, ticks, ariaLabel }: SliderProps) {
  const display = format ? format(value) : String(value);
  const ticksId = useId();
  const commit = onCommit && ((e: SyntheticEvent<HTMLInputElement>) => onCommit(Number(e.currentTarget.value)));
  return (
    <label className={`inline-flex items-center gap-2 text-sm ${disabled ? 'opacity-50' : ''}`.trim()}>
      <span className="font-medium">
        {label}
        {unit ? <span className="text-[var(--text-muted)]"> ({unit})</span> : null}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        list={ticks?.length ? ticksId : undefined}
        aria-label={ariaLabel}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="accent-[var(--accent-blue)]"
      />
      {ticks?.length ? (
        <datalist id={ticksId}>
          {ticks.map((tick) => (
            <option key={tick} value={tick} />
          ))}
        </datalist>
      ) : null}
      <span className="inline-block min-w-[3ch] text-left font-mono tabular-nums">{display}</span>
    </label>
  );
}

interface ToggleProps {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function Toggle({ label, checked, onChange }: ToggleProps) {
  return (
    <label className="inline-flex select-none items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.checked)}
        className="accent-[var(--accent-blue)]"
      />
      {label}
    </label>
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary';
}

export function Button({ variant = 'primary', className = '', ...rest }: ButtonProps) {
  const base = variant === 'secondary' ? 'btn btn-secondary' : 'btn';
  return <button className={`${base} ${className}`.trim()} {...rest} />;
}

/** Starts and stops an animation. Keeps its width when the word changes. */
export function PlayButton({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  const Icon = playing ? Pause : Play;
  return (
    <Button
      type="button"
      variant="secondary"
      className="inline-flex min-w-24 items-center justify-center gap-2"
      onClick={onToggle}
    >
      <Icon aria-hidden="true" className="h-4 w-4" />
      {playing ? 'Pause' : 'Play'}
    </Button>
  );
}

interface SegmentedProps<T extends string | number> {
  /** Accessible name for the group. */
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: ReactNode }[];
}

/** One choice out of a few short ones, all visible at once. */
export function Segmented<T extends string | number>({ label, value, onChange, options }: SegmentedProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex divide-x divide-[var(--grid-line)] overflow-hidden rounded-[var(--radius-control)] border border-[var(--grid-line)]"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={[
              'inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-semibold transition-colors',
              'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current',
              active
                ? 'bg-[var(--accent-blue)] text-[var(--on-accent)]'
                : 'bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:text-[var(--accent-blue)]',
            ].join(' ')}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  label?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  /** Accessible name when there is no visible label. */
  ariaLabel?: string;
}

export function Select({ label, value, onChange, options, ariaLabel }: SelectProps) {
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      {label ? <span className="font-medium">{label}</span> : null}
      <select
        value={value}
        aria-label={ariaLabel}
        onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value)}
        className="rounded-md border border-current bg-[var(--surface-elevated)] px-2 py-1 text-[var(--text-primary)]"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}
