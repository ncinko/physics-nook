import { useState } from 'react';
import { Button, Select } from '../shared/InlineControls';
import type { SensorChannel } from '../../lib/sensors/types';

interface SensorCardProps {
  /** The channel as shown, `unit` being the chosen one. */
  channel: SensorChannel;
  value: string;
  /** The graphed channel, which Collect triggers on and Analyze reads. */
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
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

/** One connected sensor: its reading and the settings that belong to it. */
export default function SensorCard({
  channel,
  value,
  selected,
  disabled,
  onSelect,
  onZero,
  onUnit,
  calibration,
}: SensorCardProps) {
  const [massKg, setMassKg] = useState('');
  const [note, setNote] = useState('');

  return (
    <article
      aria-label={channel.name}
      className={`flex flex-col gap-2 rounded-lg border bg-[var(--surface-elevated)] p-3 ${
        selected ? 'border-[var(--accent-blue)]' : 'border-[var(--grid-line)]'
      }`}
    >
      <button
        type="button"
        aria-pressed={selected}
        title="Graph this sensor"
        onClick={onSelect}
        className="flex flex-col text-left"
      >
        <span className="type-label">{channel.name}</span>
        <span className="font-mono text-2xl tabular-nums">
          {value} <span className="text-base text-[var(--text-muted)]">{channel.unit}</span>
        </span>
      </button>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={onZero} disabled={disabled}>
          Zero
        </Button>
        {channel.scales && channel.scales.length > 1 ? (
          <Select
            label="Units"
            value={channel.unit}
            onChange={onUnit}
            options={channel.scales.map((scale) => ({ value: scale.unit, label: scale.unit }))}
          />
        ) : null}
      </div>
      {calibration ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Calibrate with a known weight</summary>
          <p className="type-supporting my-2 text-[var(--text-muted)]">
            Zero the empty sensor. Put a known mass on it, keep it still, then press Calibrate. Heavier
            is better: your own weight from a bathroom scale works well.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2">
              <span className="font-medium">Mass</span>
              <input
                type="text"
                inputMode="decimal"
                value={massKg}
                onChange={(event) => setMassKg(event.target.value)}
                className="w-20 rounded-md border border-[var(--grid-line)] bg-[var(--surface-plot)] px-2 py-1 text-right font-mono tabular-nums"
              />
              <span className="text-[var(--text-muted)]">kg</span>
            </label>
            <Button
              variant="secondary"
              onClick={() => setNote(calibration.onCalibrate(Number.parseFloat(massKg)))}
              disabled={disabled}
            >
              Calibrate
            </Button>
            {calibration.applied ? (
              <Button variant="secondary" onClick={() => setNote(calibration.onReset())} disabled={disabled}>
                Reset
              </Button>
            ) : null}
          </div>
          <p role="status" className="type-supporting mb-0 mt-2">
            {note}
          </p>
        </details>
      ) : null}
    </article>
  );
}
