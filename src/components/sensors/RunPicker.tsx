import { useRef, useState } from 'react';
import { Check, ChevronDown, Trash2 } from 'lucide-react';
import Popover from './Popover';
import { ToolButton } from './toolbar';
import type { SensorRun } from '../../lib/sensors/types';

interface RunPickerProps {
  runs: SensorRun[];
  /** The run on screen, 'all' for every run together, or null for live. */
  shown: string | null;
  live: boolean;
  disabled: boolean;
  onShow: (shown: string | null) => void;
  onDelete: (id: string) => void;
}

/** What the graphs draw: the live stream, one saved run, or all of them. */
export default function RunPicker({ runs, shown, live, disabled, onShow, onDelete }: RunPickerProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const label =
    shown === 'all' ? 'All runs' : (runs.find((run) => run.id === shown)?.label ?? (live ? 'Live' : 'Runs'));

  const choice = (value: string | null, text: string) => (
    <button
      type="button"
      aria-pressed={value === shown}
      onClick={() => {
        onShow(value);
        setOpen(false);
      }}
      className="flex min-w-0 flex-1 items-center gap-2 rounded-[calc(var(--radius-control)-0.25rem)] px-2 py-1.5 text-left hover:bg-[var(--sim-bg)]"
    >
      <span className="h-4 w-4 shrink-0">
        {value === shown ? <Check aria-hidden="true" className="h-4 w-4 text-[var(--accent-blue)]" /> : null}
      </span>
      <span className="truncate">{text}</span>
    </button>
  );

  return (
    <>
      <ToolButton
        ref={buttonRef}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Choose what the graphs show"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        {label}
        <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-[var(--text-muted)]" />
      </ToolButton>
      {open ? (
        <Popover label="Runs" anchor={() => buttonRef.current} onClose={() => setOpen(false)} className="w-52 !gap-0 !p-1">
          {live ? choice(null, 'Live') : null}
          {runs.map((run) => (
            <div key={run.id} className="flex items-center">
              {choice(run.id, run.label)}
              <button
                type="button"
                aria-label={`Delete ${run.label}`}
                title="Delete"
                className="rounded p-1.5 text-[var(--text-muted)] hover:text-[var(--accent-red)]"
                onClick={() => onDelete(run.id)}
              >
                <Trash2 aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          ))}
          {runs.length > 1 ? choice('all', 'All runs together') : null}
          {runs.length === 0 ? <p className="type-supporting m-0 px-2 py-1.5">Recorded runs appear here.</p> : null}
        </Popover>
      ) : null}
    </>
  );
}
