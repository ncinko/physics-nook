/** Sensor runs as columns for Nook Sheets: measured channels only. DOM-free. */
import type { DataColumn, DataTable } from '../sheets/handoff.ts';
import type { SensorChannel, SensorRun, TimeRange } from './types.ts';

/** As many as the readings on screen have. */
const VALUE_DECIMALS = 3;

/** "Position (m)", with the port, as in "Position DIG 1 (m)", when another sensor measures the same. */
const headingFor = (channel: SensorChannel, channels: readonly SensorChannel[]): string => {
  const shared = channels.filter(({ quantity }) => quantity === channel.quantity).length > 1;
  const port = /\(([^()]+)\)$/.exec(channel.name)?.[1];
  const name = shared ? (port ? `${channel.quantity} ${port}` : channel.name) : channel.quantity;
  return channel.unit ? `${name} (${channel.unit})` : name;
};

/** Enough decimal places to tell one sample time from the next. */
export const timeDecimals = (t: readonly number[]): number => {
  const step = t.length > 1 ? (t[t.length - 1] - t[0]) / (t.length - 1) : 0;
  return step > 0 ? Math.min(6, Math.max(2, Math.ceil(0.5 - Math.log10(step)))) : 2;
};

/** Each run gets a time column and one per sensor. A `range` keeps only the readings within it. */
export const sheetTable = (runs: readonly SensorRun[], range: TimeRange | null = null): DataTable => ({
  title: runs.length === 1 ? `Sensor Lab ${runs[0].label}` : 'Sensor Lab runs',
  columns: runs.flatMap((run): DataColumn[] => {
    const prefix = runs.length > 1 ? `${run.label}: ` : '';
    const kept = run.t.flatMap((time, index) => (!range || (time >= range.min && time <= range.max) ? [index] : []));
    const t = kept.map((index) => run.t[index]);
    return [
      { heading: `${prefix}Time (s)`, values: t, decimals: timeDecimals(t) },
      ...run.channels.map((channel, column) => ({
        heading: prefix + headingFor(channel, run.channels),
        values: kept.map((index) => run.values[column][index]),
        decimals: VALUE_DECIMALS,
      })),
    ];
  }),
});
