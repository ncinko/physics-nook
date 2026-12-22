import Readout from '../shared/Readout';
import { Pick, ToolButton } from './toolbar';
import { sig, type FitKind, type FitSummary, type SeriesStats } from '../../lib/sensors/analysis';
import type { SensorChannel } from '../../lib/sensors/types';
import { SHEETS_NAME } from '../../lib/sheets/appName';

const fmt = (value: number | null | undefined, digits = 3) =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);

const FIT_OPTIONS = [
  { value: 'none', label: 'No fit' },
  { value: 'linear', label: 'Linear fit' },
  { value: 'quadratic', label: 'Quadratic fit' },
  { value: 'proportional', label: 'Proportional fit' },
];

interface AnalysisStripProps {
  /** The channels on this graph, and which one the numbers are for. */
  channels: SensorChannel[];
  channel: SensorChannel;
  onChannel: (id: string) => void;
  window: { min: number; max: number };
  stats: SeriesStats | null;
  area: number | null;
  fitKind: FitKind;
  onFitKind: (kind: FitKind) => void;
  fit: FitSummary | null;
  onOpenInSheets: () => void;
}

/**
 * Statistics and curve fitting for the chosen window of one run. It is part of
 * the frame of the graph it describes, so there is no doubt which that is.
 */
export default function AnalysisStrip({
  channels,
  channel,
  onChannel,
  window: range,
  stats,
  area,
  fitKind,
  onFitKind,
  fit,
  onOpenInSheets,
}: AnalysisStripProps) {
  return (
    <section
      aria-label="Analysis"
      className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-[var(--grid-line)] px-3 py-2 text-sm"
    >
      {channels.length > 1 ? (
        <Pick
          label="Sensor to analyze"
          value={channel.id}
          onChange={onChannel}
          options={channels.map((entry) => ({ value: entry.id, label: entry.name }))}
        />
      ) : null}
      <span className="tabular-nums text-[var(--text-muted)]" title="Drag the dashed lines on the graph to change this">
        {fmt(range.min, 2)} to {fmt(range.max, 2)} s
      </span>
      {stats ? (
        <Readout variant="inline">
          <Readout.Value label="Max" value={fmt(stats.max)} unit={channel.unit} />
          <Readout.Value label="Min" value={fmt(stats.min)} unit={channel.unit} />
          <Readout.Value label="Mean" value={fmt(stats.mean)} unit={channel.unit} />
          <Readout.Value label="Std dev" value={fmt(stats.std)} unit={channel.unit} />
          <Readout.Value label="Area" value={fmt(area)} unit={`${channel.unit}·s`} />
        </Readout>
      ) : (
        <span className="text-[var(--text-muted)]">No samples in this window.</span>
      )}
      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
        <Pick part="fit" label="Curve fit" value={fitKind} onChange={(value) => onFitKind(value as FitKind)} options={FIT_OPTIONS} />
        {fitKind !== 'none' ? (
          <span className="tabular-nums">
            {fit ? (
              <>
                {fit.equation} <span className="text-[var(--text-muted)]">(R² = {sig(fit.rSquared, 4)})</span>
              </>
            ) : (
              'Not enough points in this window.'
            )}
          </span>
        ) : null}
      </span>
      <ToolButton data-lab-part="sheets" onClick={onOpenInSheets} disabled={!stats} title="Opens the selected interval" className="-ml-2">
        Open in {SHEETS_NAME}
      </ToolButton>
    </section>
  );
}
