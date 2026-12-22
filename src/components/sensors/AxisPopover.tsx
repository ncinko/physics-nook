import { useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '../shared/InlineControls';
import Popover from './Popover';
import { inputClass } from './toolbar';
import { withBound, zoomRange, type AxisRange } from '../../lib/sensors/axis';

const fmt = (value: number) => (Number.isFinite(value) ? value.toFixed(3) : '');

interface AxisPopoverProps {
  label: string;
  unit: string;
  range: AxisRange;
  manual: boolean;
  onChange: (range: AxisRange | null) => void;
  onClose: () => void;
  anchor: () => Element | null;
  side: 'above' | 'right';
}

/**
 * Range controls for one axis, opened from the axis or its numbers. A half-typed
 * number sits in a draft until Enter or blur commits it, so typing a minus sign
 * does not collapse the plot.
 */
export default function AxisPopover({
  label,
  unit,
  range,
  manual,
  onChange,
  onClose,
  anchor,
  side,
}: AxisPopoverProps) {
  const [draft, setDraft] = useState<{ which: 'min' | 'max'; text: string } | null>(null);

  const commit = () => {
    if (draft) {
      const next = withBound(range, draft.which, draft.text);
      if (next) onChange(next);
    }
    setDraft(null);
  };

  const field = (which: 'min' | 'max') => (
    <input
      type="text"
      inputMode="decimal"
      aria-label={`${label} axis ${which}`}
      value={draft?.which === which ? draft.text : fmt(range[which])}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft({ which, text: event.target.value })}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setDraft(null);
      }}
      className={`${inputClass} w-20 text-right`}
    />
  );

  return (
    <Popover label={`${label} axis range`} anchor={anchor} side={side} onClose={onClose}>
      <p className="m-0 font-semibold">
        {label} range, {unit}
      </p>
      <div className="flex items-center gap-1.5 text-sm">
        {field('min')}
        <span className="text-[var(--text-muted)]">to</span>
        {field('max')}
      </div>
      <div className="flex items-center gap-1.5">
        <Button variant="secondary" aria-label={`Zoom in on ${label}`} onClick={() => onChange(zoomRange(range, 0.5))}>
          <ZoomIn aria-hidden="true" className="h-4 w-4" />
        </Button>
        <Button variant="secondary" aria-label={`Zoom out on ${label}`} onClick={() => onChange(zoomRange(range, 2))}>
          <ZoomOut aria-hidden="true" className="h-4 w-4" />
        </Button>
        <Button variant="secondary" disabled={!manual} onClick={() => onChange(null)}>
          Autoscale
        </Button>
      </div>
    </Popover>
  );
}
