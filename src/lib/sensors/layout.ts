/** How the user has arranged the sensor lab, and its saved form. DOM-free. */

import { DEFAULT_MARKS, type PlotMarks } from './plots.ts';

export interface LabLayout {
  /** Width of the sensor column, in px. */
  sensorsWidth: number;
  sensorsShown: boolean;
  /** Height of each graph from the top, in px; null for the default. */
  heights: (number | null)[];
  /** Points, lines or both, for graphs without a choice of their own. */
  marks: PlotMarks;
}

export const LAYOUT_STORAGE_KEY = 'physics-nook-sensor-lab-layout-v1';
export const SENSORS_WIDTH = { min: 140, max: 480, initial: 200 };
/** Dragged narrower than this, the sensor column closes. */
const CLOSE_BELOW = 90;
export const MIN_PLOT_HEIGHT = 140;

export const DEFAULT_LAYOUT: LabLayout = {
  sensorsWidth: SENSORS_WIDTH.initial,
  sensorsShown: true,
  heights: [],
  marks: DEFAULT_MARKS,
};

/** A lone graph gets more room than several. */
export const plotHeight = (layout: LabLayout, index: number, count: number): number =>
  layout.heights[index] ?? (count === 1 ? 420 : 250);

export const withSensorsWidth = (layout: LabLayout, width: number): LabLayout =>
  width < CLOSE_BELOW
    ? { ...layout, sensorsShown: false }
    : {
        ...layout,
        sensorsShown: true,
        sensorsWidth: Math.round(Math.min(SENSORS_WIDTH.max, Math.max(SENSORS_WIDTH.min, width))),
      };

/**
 * Moves the divider under graph `index` by `delta`. On the page the graph simply
 * grows and the page with it. In fullscreen the total is fixed (`trade`), so the
 * graph below gives up what this one gains.
 */
export const dragDivider = (
  heights: readonly number[],
  index: number,
  delta: number,
  trade: boolean,
): number[] => {
  const next = [...heights];
  if (!trade) {
    next[index] = Math.max(MIN_PLOT_HEIGHT, heights[index] + delta);
    return next;
  }
  if (index + 1 >= heights.length) return next;
  const total = heights[index] + heights[index + 1];
  const low = Math.min(MIN_PLOT_HEIGHT, total / 2);
  next[index] = Math.min(total - low, Math.max(low, heights[index] + delta));
  next[index + 1] = total - next[index];
  return next;
};

/** Anything unreadable falls back to the default layout. */
export const parseLayout = (stored: string | null): LabLayout => {
  try {
    const value = JSON.parse(stored ?? 'null') as Partial<LabLayout> | null;
    if (!value || typeof value !== 'object') return DEFAULT_LAYOUT;
    const base = Number.isFinite(value.sensorsWidth)
      ? withSensorsWidth(DEFAULT_LAYOUT, Math.max(SENSORS_WIDTH.min, value.sensorsWidth as number))
      : DEFAULT_LAYOUT;
    const { points, lines } = value.marks ?? {};
    return {
      ...base,
      marks: points === true || lines === true ? { points: points === true, lines: lines === true } : DEFAULT_MARKS,
      sensorsShown: value.sensorsShown !== false,
      heights: Array.isArray(value.heights)
        ? value.heights.map((h) => (Number.isFinite(h) ? Math.max(MIN_PLOT_HEIGHT, h as number) : null))
        : [],
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
};
