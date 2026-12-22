import { useRef, useState } from 'react';
import { Button } from '../shared/InlineControls';
import Popover from './Popover';
import { Row, inputClass, toolClass } from './toolbar';
import type { SensorChannel } from '../../lib/sensors/types';

interface SensorTileProps {
  /** The channel as shown, `unit` being the chosen one. */
  channel: SensorChannel;
  value: string;
  /** Colour of its trace, when it is on a graph. */
  color: string | null;
  /** While recording, a run must not change scale part way through. */
  locked: boolean;
  onZero: () => void;
  onUnit: (unit: string) => void;
  /** Known-weight calibration, for force sensors on real hardware. */
  calibration?: {
    applied: boolean;
    /** Returns what to tell the user. */
    onCalibrate: (massKg: number) => string;
    onReset: () => string;
  };
}

/** One connected sensor's reading. The whole tile opens that sensor's settings. */
export default function SensorTile({
  channel,
  value,
  color,
  locked,
  onZero,
  onUnit,
  calibration,
}: SensorTileProps) {
  const tileRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [massKg, setMassKg] = useState('');
  const [note, setNote] = useState('');

  return (
    <>
      <button
        ref={tileRef}
        type="button"
        data-lab-part={channel.quantity === 'Position' ? 'reading' : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${channel.name}: ${value} ${channel.unit}. Settings`}
        onClick={() => setOpen((current) => !current)}
        className="sensor-lab-tile block w-full rounded-[var(--radius-control)] border border-[var(--grid-line)] bg-[var(--surface-elevated)] px-3 py-2 text-left transition-colors hover:border-[var(--accent-blue)] aria-expanded:border-[var(--accent-blue)]"
      >
        <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]">
          {color ? (
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
          ) : null}
          <span className="truncate">{channel.name}</span>
        </span>
        <span className="sensor-lab-reading block whitespace-nowrap font-semibold leading-tight tabular-nums">
          {value} <span className="text-[0.6em] font-normal text-[var(--text-muted)]">{channel.unit}</span>
        </span>
      </button>
      {open ? (
        <Popover
          label={`${channel.name} settings`}
          anchor={() => tileRef.current}
          side="left"
          onClose={() => setOpen(false)}
          className="w-64"
        >
          <p className="m-0 font-semibold">{channel.name}</p>
          <Button variant="secondary" onClick={onZero} disabled={locked}>
            Zero
          </Button>
          {channel.scales && channel.scales.length > 1 ? (
            <Row label="Units">
              <span role="group" aria-label="Units" className="inline-flex gap-1">
                {channel.scales.map((scale) => (
                  <button
                    key={scale.unit}
                    type="button"
                    aria-pressed={scale.unit === channel.unit}
                    disabled={locked}
                    onClick={() => onUnit(scale.unit)}
                    className={toolClass}
                  >
                    {scale.unit}
                  </button>
                ))}
              </span>
            </Row>
          ) : null}
          {calibration ? (
            <details>
              <summary className="cursor-pointer font-semibold">Calibrate with a known mass</summary>
              <p className="type-supporting my-2">
                Zero it empty, then rest a known mass on it. Heavier is better.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Mass in kilograms"
                  value={massKg}
                  onChange={(event) => setMassKg(event.target.value)}
                  className={`${inputClass} w-16 text-right`}
                />
                <span className="text-[var(--text-muted)]">kg</span>
                <Button
                  variant="secondary"
                  disabled={locked}
                  onClick={() => setNote(calibration.onCalibrate(Number.parseFloat(massKg)))}
                >
                  Calibrate
                </Button>
              </div>
              {calibration.applied ? (
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => setNote(calibration.onReset())}
                  className="mt-2 text-[var(--accent-blue)] underline underline-offset-2"
                >
                  Remove calibration
                </button>
              ) : null}
              <p role="status" className="type-supporting mb-0 mt-2 empty:hidden">
                {note}
              </p>
            </details>
          ) : null}
          {locked ? <p className="type-supporting m-0">Locked while recording.</p> : null}
        </Popover>
      ) : null}
    </>
  );
}
