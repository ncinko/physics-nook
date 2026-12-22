/** Which channels each graph in the sensor lab shows. DOM-free. */

import type { SensorChannel } from './types.ts';

export const MAX_PLOTS = 4;

export interface PlotSpec {
  key: number;
  /** The chosen channel ids; null until the user chooses. */
  show: string[] | null;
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

/** A new graph starts on something not yet shown, if anything is left. */
export const nextPlot = (
  plots: readonly PlotSpec[],
  channels: readonly SensorChannel[],
  preferred: string,
): PlotSpec => {
  const used = new Set(plots.flatMap((plot) => shownIds(plot, channels, preferred)));
  const spare = channels.find((channel) => !used.has(channel.id)) ?? channels[0];
  return {
    key: Math.max(0, ...plots.map((plot) => plot.key)) + 1,
    show: spare ? [spare.id] : null,
  };
};
