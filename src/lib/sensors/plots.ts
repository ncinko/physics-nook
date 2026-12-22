/** Which channels each graph in the sensor lab shows. DOM-free. */

import { baseId, isDerived } from './derived.ts';
import type { SensorChannel } from './types.ts';

export const MAX_PLOTS = 4;

/** How a graph draws its data; at least one is on. */
export interface PlotMarks {
  points: boolean;
  lines: boolean;
}

export const DEFAULT_MARKS: PlotMarks = { points: false, lines: true };

/**
 * Splits a trace where samples are missing, so a line never bridges a stretch
 * that was not measured. Missing means a step well beyond the usual spacing.
 */
export const lineRuns = <T extends { x: number }>(points: readonly T[]): T[][] => {
  if (points.length === 0) return [];
  const steps = points.slice(1).map((point, index) => point.x - points[index].x);
  const usual = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)] ?? 0;
  const runs: T[][] = [[points[0]]];
  steps.forEach((step, index) => {
    if (step > usual * 2.5) runs.push([]);
    runs[runs.length - 1].push(points[index + 1]);
  });
  return runs;
};

export interface PlotSpec {
  key: number;
  /** The chosen channel ids; null until the user chooses. */
  show: string[] | null;
  /** Absent until chosen, when the last choice made on any graph applies. */
  marks?: PlotMarks;
}

/**
 * What a graph draws. Until the user chooses, that is the preferred channel and
 * every other of the same quantity and unit. A choice whose sensors have all
 * gone falls back the same way; an empty choice stays empty.
 */
export const shownIds = (
  plot: PlotSpec,
  channels: readonly SensorChannel[],
  preferred: string,
): string[] => {
  if (plot.show) {
    const present = channels.filter((channel) => plot.show?.includes(channel.id));
    if (present.length > 0 || plot.show.length === 0) return present.map((channel) => channel.id);
  }
  const lead = channels.find((channel) => channel.id === preferred) ?? channels[0];
  if (!lead) return [];
  return channels
    .filter((channel) => channel.quantity === lead.quantity && channel.unit === lead.unit)
    .map((channel) => channel.id);
};

export const toggled = (ids: readonly string[], id: string): string[] =>
  ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];

/** A new graph starts on something not yet shown, if anything is left: first the velocity of a position that is. */
export const nextPlot = (
  plots: readonly PlotSpec[],
  channels: readonly SensorChannel[],
  preferred: string,
): PlotSpec => {
  const used = new Set(plots.flatMap((plot) => shownIds(plot, channels, preferred)));
  const unused = channels.filter((channel) => !used.has(channel.id));
  const spare = unused.find(({ id }) => isDerived(id) && used.has(baseId(id))) ?? unused[0] ?? channels[0];
  return {
    key: Math.max(0, ...plots.map((plot) => plot.key)) + 1,
    show: spare ? [spare.id] : null,
  };
};
