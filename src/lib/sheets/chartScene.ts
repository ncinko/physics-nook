/** Turns a chart and its data into shapes, and the shapes into SVG. The same picture is used on screen, in a PNG and on paper. */
import { bucketOf, bucketsFor, numberScale } from './chartScale.ts';
import type { Scale } from './chartScale.ts';
import type { ChartData, SeriesData } from './chartData.ts';
import type { Chart, ChartSeries, PointShape } from './chartTypes.ts';
import { displayText } from './display.ts';
import { fitTrend } from './trendline.ts';
import type { TrendFit } from './trendline.ts';

export interface ChartTheme {
  surface: string;
  text: string;
  muted: string;
  grid: string;
  axis: string;
  /** The first colours, in the order they are given to series. */
  series: readonly string[];
  /** Makes a colour chosen by a person visible on the surface. */
  adapt: (color: string) => string;
  /** Text on a filled slice. */
  on: (fill: string) => string;
}

export type MeasureText = (text: string, size: number, bold?: boolean) => number;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Shape =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  /** `halo` keeps a mark apart from what it covers. */
  | { kind: 'path'; d: string; fill?: string; stroke?: string; width?: number; halo?: string; clip?: Box }
  | { kind: 'text'; x: number; y: number; text: string; size: number; color: string; bold?: boolean; anchor?: 'middle' | 'end'; rotate?: number }
  | { kind: 'box'; box: Box; fill: string };

/** Something the pointer can ask about. */
export interface Mark {
  x: number;
  y: number;
  color: string;
  /** Covered by a bar or slice; otherwise the nearest mark answers. */
  covers?: (x: number, y: number) => boolean;
  lines: () => string[];
}

export interface Scene {
  width: number;
  height: number;
  shapes: Shape[];
  marks: Mark[];
  notes: string[];
  /** What a screen reader says. */
  summary: string;
}

export const CHART_TYPES: { id: Chart['type']; label: string }[] = [
  { id: 'scatter', label: 'Scatter chart' },
  { id: 'line', label: 'Line chart' },
  { id: 'column', label: 'Column chart' },
  { id: 'bar', label: 'Bar chart' },
  { id: 'histogram', label: 'Histogram' },
  { id: 'pie', label: 'Pie chart' },
];

export const SHAPES: PointShape[] = ['circle', 'square', 'triangle', 'diamond', 'cross', 'plus'];
/** Series past the last colour start again with another point, so no two look the same. */
export const seriesShape = (series: ChartSeries | undefined, index: number): PointShape => series?.shape ?? SHAPES[index % SHAPES.length];
export const seriesColor = (series: ChartSeries | undefined, index: number, theme: ChartTheme): string =>
  series?.color ? theme.adapt(series.color) : theme.series[index % theme.series.length];

export const autoTitles = (chart: Chart, data: ChartData): { title: string; x: string; y: string } => {
  const y = data.series.length === 1 ? data.series[0].name : '';
  if (chart.type === 'histogram') return { title: y ? `Histogram of ${y}` : data.series.length ? 'Histogram' : '', x: y, y: 'Count' };
  const names = data.series.map(({ name }) => name).join(', ');
  return { title: chart.type === 'pie' ? (data.series[0]?.name ?? '') : data.labelName && names ? `${names} vs. ${data.labelName}` : names, x: data.labelName, y };
};

/** Four decimals, and more when that would call a fit perfect that is not. */
const rSquaredText = (value: number): string => {
  let digits = 4;
  while (digits < 10 && value < 1 && Number(value.toFixed(digits)) === 1) digits += 1;
  return String(Number(value.toFixed(digits)));
};

const BAR = 24;
const GAP = 2;
const MAX_SLICES = 8;

const pointPath = (shape: PointShape, x: number, y: number, r: number): string => {
  const n = (value: number): string => value.toFixed(2);
  if (shape === 'circle') return `M${n(x - r)} ${n(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
  if (shape === 'square') return `M${n(x - r * 0.9)} ${n(y - r * 0.9)}h${n(r * 1.8)}v${n(r * 1.8)}h${n(-r * 1.8)}z`;
  if (shape === 'triangle') return `M${n(x)} ${n(y - r * 1.15)}L${n(x + r * 1.1)} ${n(y + r * 0.85)}H${n(x - r * 1.1)}z`;
  if (shape === 'diamond') return `M${n(x)} ${n(y - r * 1.25)}L${n(x + r * 1.1)} ${n(y)}L${n(x)} ${n(y + r * 1.25)}L${n(x - r * 1.1)} ${n(y)}z`;
  const d = shape === 'cross' ? r * 0.85 : r * 1.1;
  return shape === 'cross'
    ? `M${n(x - d)} ${n(y - d)}L${n(x + d)} ${n(y + d)}M${n(x - d)} ${n(y + d)}L${n(x + d)} ${n(y - d)}`
    : `M${n(x - d)} ${n(y)}H${n(x + d)}M${n(x)} ${n(y - d)}V${n(y + d)}`;
};

/** A bar with its far end rounded and its base square. */
const barPath = (box: Box, end: 'top' | 'bottom' | 'left' | 'right' | null): string => {
  const { x, y, width: w, height: h } = box;
  const r = end ? Math.min(4, w / 2, h / 2) : 0;
  const [tl, tr, br, bl] = { top: [r, r, 0, 0], right: [0, r, r, 0], bottom: [0, 0, r, r], left: [r, 0, 0, r], none: [0, 0, 0, 0] }[end ?? 'none'].map((value) => value.toFixed(2));
  const arc = (radius: string, dx: string, dy: string): string => (radius === '0.00' ? '' : `a${radius} ${radius} 0 0 1 ${dx} ${dy}`);
  return `M${x + Number(tl)} ${y}H${x + w - Number(tr)}${arc(tr, tr, tr)}V${y + h - Number(br)}${arc(br, `-${br}`, br)}H${x + Number(bl)}${arc(bl, `-${bl}`, `-${bl}`)}V${y + Number(tl)}${arc(tl, tl, `-${tl}`)}z`;
};

export const buildScene = (chart: Chart, data: ChartData, theme: ChartTheme, measure: MeasureText): Scene => {
  const { width, height, type } = chart;
  const shapes: Shape[] = [];
  const marks: Mark[] = [];
  const notes = [...data.notes];
  const auto = autoTitles(chart, data);
  const title = chart.title ?? auto.title;
  const kind = CHART_TYPES.find(({ id }) => id === type)!.label;
  const total = data.series.reduce((count, { points }) => count + points.length, 0);
  const summary = `${title ? `${title}. ` : ''}${kind} with ${data.series.length} series and ${total} points.`;
  const scene: Scene = { width, height, shapes, marks, notes, summary };

  const fit = (text: string, room: number, size: number, bold?: boolean): string => {
    if (measure(text, size, bold) <= room) return text;
    let end = text.length;
    while (end > 0 && measure(`${text.slice(0, end)}…`, size, bold) > room) end -= 1;
    return end ? `${text.slice(0, end).trimEnd()}…` : '';
  };
  const write = (text: string, x: number, y: number, size: number, color: string, more: { bold?: boolean; anchor?: 'middle' | 'end'; rotate?: number } = {}): void => {
    if (text) shapes.push({ kind: 'text', text, x, y, size, color, ...more });
  };

  let top = 10;
  if (title) {
    write(fit(title, width - 56, 16, true), 14, top + 16, 16, theme.text, { bold: true });
    top += 24;
  }
  if (chart.subtitle) {
    write(fit(chart.subtitle, width - 28, 12), 14, top + 12, 12, theme.muted);
    top += 18;
  }

  if (total === 0) {
    write(fit(chart.series.length ? type === 'scatter' ? 'No row has both an x and a y number' : 'There are no numbers in these cells to plot' : 'Choose cells to plot in Setup', width - 28, 13), width / 2, height / 2 + 8, 13, theme.muted, { anchor: 'middle' });
    return scene;
  }

  // --- Trendlines come first: their equations go in the legend. ---
  const trends = data.series.map(({ name, points }, i): TrendFit | null => {
    const { trend } = chart.series[i];
    if (!trend || !(type === 'scatter' || type === 'line' || type === 'column')) return null;
    const result = fitTrend(trend, points);
    if (typeof result !== 'string') return result;
    notes.push(`${name}: ${result}`);
    return null;
  });

  // --- Legend ---
  interface Item {
    label: string;
    color: string;
    shape: PointShape | 'line' | 'fill';
  }
  const colors = data.series.map((_, i) => seriesColor(chart.series[i], i, theme));
  const isDots = (i: number): boolean => type === 'scatter' || (type === 'line' && (chart.series[i].pointSize ?? 0) > 0);
  const items: Item[] = [];
  const slices = type === 'pie' ? pieSlices(data, theme) : [];
  if (type === 'pie') items.push(...slices.map(({ label, color }): Item => ({ label, color, shape: 'fill' })));
  else {
    const named = data.series.length > 1;
    data.series.forEach(({ name }, i) => {
      if (named || trends[i]) items.push({ label: name, color: colors[i], shape: isDots(i) ? seriesShape(chart.series[i], i) : type === 'line' ? 'line' : 'fill' });
      const found = trends[i];
      const trend = chart.series[i].trend;
      if (found && trend) {
        const text = [trend.equation ? found.equation : '', trend.rSquared ? `R² = ${rSquaredText(found.rSquared)}` : ''].filter(Boolean).join('\u00a0\u00a0\u00a0');
        items.push({ label: text || `Trendline for ${name}`, color: colors[i], shape: 'line' });
      }
    });
  }
  const needsLegend = type === 'pie' || data.series.length > 1 || trends.some(Boolean);
  const place = chart.legend ?? (!needsLegend ? 'none' : type === 'pie' ? 'right' : 'top');
  const KEY = 20;
  const drawItem = (item: Item, x: number, y: number, room: number): void => {
    if (item.shape === 'line') shapes.push({ kind: 'line', x1: x, y1: y - 4, x2: x + 14, y2: y - 4, color: item.color, width: 2 });
    else if (item.shape === 'fill') shapes.push({ kind: 'path', d: barPath({ x: x + 2, y: y - 9, width: 10, height: 10 }, null), fill: item.color });
    else shapes.push(point(item.shape, x + 7, y - 4, 4, item.color));
    write(fit(item.label, room - KEY, 12), x + KEY, y, 12, theme.text);
  };
  const point = (shape: PointShape, x: number, y: number, r: number, color: string): Shape =>
    shape === 'cross' || shape === 'plus' ? { kind: 'path', d: pointPath(shape, x, y, r), stroke: color, width: 2 } : { kind: 'path', d: pointPath(shape, x, y, r), fill: color };

  let right = width - 18;
  let bottom = height - 10;
  let inside: (() => void) | null = null;
  if (items.length && place !== 'none') {
    const widths = items.map(({ label }) => KEY + measure(label, 12));
    if (place === 'right') {
      const column = Math.min(Math.max(...widths), width * 0.36);
      right -= column + 14;
      const shown = items.slice(0, Math.max(1, Math.floor((bottom - top - 8) / 18)));
      const from = type === 'pie' ? Math.max(top + 14, (top + bottom - shown.length * 18) / 2 + 14) : top + 16;
      shown.forEach((item, i) => drawItem(item, right + 14, from + i * 18, column));
    } else if (place === 'inside') {
      const room = Math.min(Math.max(...widths), width * 0.55);
      // Drawn last, once the plot area is known.
      inside = () => {
        const box = { x: plot.x + 8, y: plot.y + 6, width: room + 12, height: items.length * 17 + 6 };
        shapes.push({ kind: 'box', box, fill: theme.surface });
        items.forEach((item, i) => drawItem(item, box.x + 6, box.y + 15 + i * 17, room));
      };
    } else {
      const rows: { item: Item; x: number; width: number }[][] = [[]];
      let x = 0;
      items.forEach((item, i) => {
        const w = Math.min(widths[i], width - 28);
        if (x > 0 && x + w > width - 28) {
          rows.push([]);
          x = 0;
        }
        rows[rows.length - 1].push({ item, x, width: w });
        x += w + 18;
      });
      const shown = rows.slice(0, Math.max(1, Math.floor((height * 0.3) / 18)));
      const from = place === 'top' ? top + 14 : bottom - (shown.length - 1) * 18 - 2;
      shown.forEach((row, r) => row.forEach((part) => drawItem(part.item, 14 + part.x, from + r * 18, part.width)));
      if (place === 'top') top += shown.length * 18 + 4;
      else bottom -= shown.length * 18 + 6;
    }
  }

  if (type === 'pie') {
    drawPie();
    return scene;
  }

  function drawPie(): void {
    const sum = slices.reduce((all, { value }) => all + value, 0);
    if (data.series[0].points.some(({ y }) => y < 0)) notes.push('A pie chart cannot show negative values, so they are left out.');
    if (data.series.length > 1) notes.push('A pie chart shows only the first series.');
    const cx = (14 + right) / 2;
    const cy = (top + bottom) / 2;
    const r = Math.max(10, Math.min(right - 14, bottom - top) / 2 - 6);
    const hole = chart.hole ? r * 0.55 : 0;
    let from = -Math.PI / 2;
    for (const { label, value, color } of slices) {
      const share = value / sum;
      const start = from;
      const to = start + share * 2 * Math.PI;
      from = to;
      const at = (angle: number, radius: number): string => `${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`;
      const large = share > 0.5 ? 1 : 0;
      const ring = (radius: number, sweep: 1 | 0): string => `M${cx - radius} ${cy}a${radius} ${radius} 0 1 ${sweep} ${2 * radius} 0a${radius} ${radius} 0 1 ${sweep} ${-2 * radius} 0z`;
      const d = share > 0.9999
        ? ring(r, 1) + (hole ? ring(hole, 0) : '')
        : hole
          ? `M${at(start, r)}A${r} ${r} 0 ${large} 1 ${at(to, r)}L${at(to, hole)}A${hole} ${hole} 0 ${large} 0 ${at(start, hole)}z`
          : `M${cx} ${cy}L${at(start, r)}A${r} ${r} 0 ${large} 1 ${at(to, r)}z`;
      shapes.push({ kind: 'path', d, fill: color, ...(share > 0.9999 ? {} : { stroke: theme.surface, width: GAP }) });
      const middle = (start + to) / 2;
      const text = `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;
      const middleR = hole ? (r + hole) / 2 : r * 0.68;
      const [mx, my] = [cx + middleR * Math.cos(middle), cy + middleR * Math.sin(middle)];
      if (share * 2 * Math.PI * middleR > 30 && (!hole || r - hole > 34)) write(text, mx, my + 4, 12, theme.on(color), { anchor: 'middle' });
      marks.push({
        x: mx, y: my, color,
        covers: (x, y) => {
          const distance = Math.hypot(x - cx, y - cy);
          const angle = (((Math.atan2(y - cy, x - cx) - start) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          return distance <= r && distance >= hole && angle <= to - start;
        },
        lines: () => [label, `${displayText(value, data.series[0].format)} (${(share * 100).toFixed(1)}%)`],
      });
    }
  }

  // --- Axes. `along` holds x or the categories, `value` holds y. A bar chart turns them round. ---
  const isBar = type === 'bar';
  const isHistogram = type === 'histogram';
  const hasBars = type === 'column' || isBar || isHistogram;
  const stacked = chart.stacked === true && (type === 'column' || isBar) && data.series.length > 1;
  const buckets = isHistogram ? bucketsFor(data.series.flatMap(({ points }) => points.map(({ y }) => y)), chart.bucket) : null;
  if (buckets && chart.bucket && buckets.width !== chart.bucket) notes.push('That bucket size would make too many groups, so it was chosen automatically.');
  const counts = buckets ? data.series.map(({ points }) => {
    const all = new Array<number>(buckets.count).fill(0);
    for (const { y } of points) all[bucketOf(y, buckets)] += 1;
    return all;
  }) : [];

  const usable = (xLog: boolean | undefined, yLog: boolean | undefined) => ({ x, y }: { x: number; y: number }): boolean => (!xLog || x > 0) && (!yLog || y > 0);
  const { xAxis } = chart;
  // Bars have no place to start from on a log axis.
  const yAxis = hasBars && chart.yAxis.log ? { ...chart.yAxis, log: false } : chart.yAxis;
  const isNumberX = data.isNumeric && !hasBars;
  const xLog = isNumberX && xAxis.log;
  const plotted = data.series.map((series): SeriesData => ({ ...series, points: series.points.filter(usable(xLog, yAxis.log)) }));
  const lost = total - plotted.reduce((count, { points }) => count + points.length, 0);
  if (lost) notes.push(`A log axis shows only values above 0, so ${lost} ${lost === 1 ? 'point is' : 'points are'} left out.`);
  if (hasBars && chart.yAxis.log) notes.push('Bars are measured from 0, so this chart has no log axis.');

  /** For each series and category: from where to where its bar goes. */
  const spans = new Map<string, [number, number]>();
  if (stacked) {
    const up = new Map<number, number>();
    const down = new Map<number, number>();
    plotted.forEach(({ points }, s) => {
      for (const { index, y } of points) {
        const side = y < 0 ? down : up;
        const base = side.get(index) ?? 0;
        spans.set(`${s} ${index}`, [base, base + y]);
        side.set(index, base + y);
      }
    });
  }
  const values = isHistogram
    ? counts.flat()
    : stacked ? [...spans.values()].flat() : plotted.flatMap(({ points }) => points.flatMap(({ y, yError }) => (yError ? [y, y - yError, y + yError] : [y])));
  const usableValues = yAxis.log ? values.filter((value) => value > 0) : values;
  const xs = plotted.flatMap(({ points }) => points.flatMap(({ x, xError }) => (xError ? [x, x - xError, x + xError] : [x])));
  const yFormat = isHistogram ? undefined : plotted.find(({ format }) => format)?.format;
  const xFormat = data.xFormat;
  const categories = data.labels.length;

  const axisTitles = { x: xAxis.title ?? auto.x, y: yAxis.title ?? auto.y };
  const [below, beside] = isBar ? [axisTitles.y, axisTitles.x] : [axisTitles.x, axisTitles.y];
  if (below) bottom -= 20;
  let left = 14 + (beside ? 20 : 0);
  top += 6;

  const widest = (labels: readonly string[]): number => labels.reduce((most, label) => Math.max(most, measure(label, 12)), 0);
  /** Fewer ticks, until their labels fit side by side. */
  const flat = (axis: typeof xAxis, all: readonly number[], room: number, options: { zero?: boolean; format?: string }): Scale => {
    let scale = numberScale(axis, all, 2, options);
    for (let target = 10; target >= 2; target -= 1) {
      scale = numberScale(axis, all, target, options);
      if (scale.ticks.length * (widest(scale.ticks.map(({ label }) => label)) + 14) <= room || scale.ticks.length <= 2) break;
    }
    return scale;
  };
  const upTarget = (room: number): number => Math.max(2, Math.min(10, Math.round(room / 42)));

  // Names under a column or line chart lie flat, slanted, or only some are shown.
  let slant = false;
  let every = 1;
  let vertical = numberScale(yAxis, usableValues, upTarget(bottom - 18 - top), { zero: hasBars, whole: isHistogram, format: yFormat });
  let horizontal: Scale | null = null;
  /** Moves the end in, so that the last number under the axis is not cut off. */
  const keepLast = (scale: Scale): void => {
    const last = scale.ticks[scale.ticks.length - 1];
    if (last) right = Math.min(right, width - 4 - (measure(last.label, 12) / 2 - (1 - scale.at(last.value)) * (right - left)));
  };
  if (isBar) {
    left += Math.min(widest(data.labels), width * 0.32) + 8;
    bottom -= 18;
    horizontal = flat(yAxis, values, right - left, { zero: true, format: yFormat });
    keepLast(horizontal);
    every = Math.max(1, Math.ceil(15 / ((bottom - top) / categories)));
  } else {
    left += widest(vertical.ticks.map(({ label }) => label)) + 8;
    if (isNumberX) {
      horizontal = flat(xAxis, xs, right - left, { format: xFormat });
      keepLast(horizontal);
      bottom -= 18;
    } else if (!isHistogram) {
      const band = (right - left) / categories;
      const most = widest(data.labels);
      if (most + 8 > band && most > 34) {
        slant = true;
        bottom -= Math.min(most, 100) * 0.71 + 14;
        every = Math.max(1, Math.ceil(16 / band));
      } else {
        bottom -= 18;
        every = Math.max(1, Math.ceil((most + 8) / band));
      }
    } else bottom -= 18;
    vertical = numberScale(yAxis, usableValues, upTarget(bottom - top), { zero: hasBars, whole: isHistogram, format: yFormat });
  }
  const plot: Box = { x: left, y: top, width: Math.max(10, right - left), height: Math.max(10, bottom - top) };
  const plotRight = plot.x + plot.width;
  const plotBottom = plot.y + plot.height;
  const vLine = (x: number, color: string): void => void shapes.push({ kind: 'line', x1: x, y1: plot.y, x2: x, y2: plotBottom, color, width: 1 });
  const hLine = (y: number, color: string): void => void shapes.push({ kind: 'line', x1: plot.x, y1: y, x2: plotRight, y2: y, color, width: 1 });
  const across = (scale: Scale, value: number): number => plot.x + scale.at(value) * plot.width;
  const upward = (value: number): number => plotBottom - vertical.at(value) * plot.height;
  const bandWidth = isBar ? plot.height / categories : plot.width / categories;
  /** Pixel of an x value or of the middle of category 1, 2, 3… */
  const xAt = (x: number): number => (horizontal && !isBar ? across(horizontal, x) : plot.x + (x - 0.5) * bandWidth);

  if (horizontal) {
    const axis = isBar ? yAxis : xAxis;
    for (const { value, label } of horizontal.ticks) {
      const x = across(horizontal, value);
      if (!axis.hideGrid) vLine(x, theme.grid);
      write(label, x, plotBottom + 16, 12, theme.muted, { anchor: 'middle' });
    }
    if (!axis.hideGrid) for (const value of horizontal.minor) vLine(across(horizontal, value), theme.grid);
  }
  if (!isBar) {
    for (const { value, label } of vertical.ticks) {
      const y = upward(value);
      if (!yAxis.hideGrid) hLine(y, theme.grid);
      write(label, plot.x - 7, y + 4, 12, theme.muted, { anchor: 'end' });
    }
    if (!yAxis.hideGrid) for (const value of vertical.minor) hLine(upward(value), theme.grid);
  }
  if (isBar) data.labels.forEach((label, i) => i % every === 0 && write(fit(label, width * 0.32, 12), plot.x - 7, plot.y + (i + 0.5) * bandWidth + 4, 12, theme.muted, { anchor: 'end' }));
  else if (buckets) {
    const labels = Array.from({ length: buckets.count + 1 }, (_, i) => displayText(Number((buckets.start + i * buckets.width).toPrecision(12)), plotted[0].format?.match(/[%$]|y|h/) ? plotted[0].format : undefined));
    const step = Math.max(1, Math.ceil((widest(labels) + 10) / (plot.width / buckets.count)));
    labels.forEach((label, i) => i % step === 0 && write(label, plot.x + (i / buckets.count) * plot.width, plotBottom + 16, 12, theme.muted, { anchor: 'middle' }));
  } else if (!isNumberX) {
    data.labels.forEach((label, i) => {
      if (i % every) return;
      const x = plot.x + (i + 0.5) * bandWidth;
      if (slant) write(fit(label, 100, 12), x + 4, plotBottom + 13, 12, theme.muted, { anchor: 'end', rotate: -45 });
      else write(label, x, plotBottom + 16, 12, theme.muted, { anchor: 'middle' });
    });
  }
  if (below) write(fit(below, plot.width, 12), plot.x + plot.width / 2, (place === 'bottom' && items.length ? plotBottom + (slant ? 0 : 36) : height - 10), 12, theme.text, { anchor: 'middle' });
  if (beside) write(fit(beside, plot.height + 20, 12), 23, plot.y + plot.height / 2, 12, theme.text, { anchor: 'middle', rotate: -90 });

  // --- The data ---
  const several = data.series.length > 1;
  const describe = (s: number, { index, x, y, xError, yError }: ChartData['series'][number]['points'][number]): string[] => {
    const { name, format } = data.series[s];
    const amount = (value: number, error: number, pattern?: string): string => displayText(value, pattern) + (error ? ` ± ${displayText(Number(error.toPrecision(6)))}` : '');
    if (!data.isNumeric) return [...(data.labels[index] ? [data.labels[index]] : []), `${name}: ${amount(y, yError, format)}`];
    return [...(several ? [name] : []), `${axisTitles.x || 'x'}: ${amount(x, xError, xFormat)}`, `${(several ? '' : axisTitles.y) || 'y'}: ${amount(y, yError, format)}`];
  };
  const inPlot = (x: number, y: number): boolean => x >= plot.x - 0.5 && x <= plotRight + 0.5 && y >= plot.y - 0.5 && y <= plotBottom + 0.5;
  const label = (text: string, x: number, y: number, anchor: 'middle' | undefined = 'middle'): void => write(text, x, y, 11, theme.text, { anchor });

  if (hasBars) {
    const n = stacked ? 1 : data.series.length;
    const scale = isBar ? horizontal! : vertical;
    const zero = Math.max(scale.min, Math.min(scale.max, 0));
    const slot = isHistogram ? (plot.width / buckets!.count - GAP) / n : Math.min(BAR, (bandWidth * 0.8) / n);
    const draw = (s: number, middle: number, from: number, to: number, isEnd: boolean, lines: () => string[], text: string): void => {
      const low = Math.max(scale.min, Math.min(from, to));
      const high = Math.min(scale.max, Math.max(from, to));
      if (high <= low) return;
      const start = middle + (stacked ? -slot / 2 : (s - n / 2) * slot);
      const thick = Math.max(0.5, slot - (n > 1 ? GAP : 0));
      const negative = to < from;
      let box: Box;
      if (isBar) {
        const x = across(scale, low);
        box = { x, y: start, width: across(scale, high) - x, height: thick };
        if (stacked && !isEnd && box.width > 2 * GAP) box = { ...box, x: negative ? x + GAP : x, width: box.width - GAP };
      } else {
        const y = upward(high);
        box = { x: start, y, width: thick, height: upward(low) - y };
        if (stacked && !isEnd && box.height > 2 * GAP) box = { ...box, y: negative ? y : y + GAP, height: box.height - GAP };
      }
      shapes.push({ kind: 'path', d: barPath(box, isEnd ? (isBar ? (negative ? 'left' : 'right') : negative ? 'bottom' : 'top') : null), fill: colors[s] });
      marks.push({
        x: isBar ? (negative ? box.x : box.x + box.width) : box.x + box.width / 2, y: isBar ? box.y + box.height / 2 : negative ? box.y + box.height : box.y, color: colors[s],
        covers: (x, y) => x >= box.x - 2 && x <= box.x + box.width + 2 && y >= box.y - 2 && y <= box.y + box.height + 2,
        lines,
      });
      if (!chart.series[s].labels || (stacked && !isEnd)) return;
      if (isBar) write(text, negative ? box.x - 5 : box.x + box.width + 5, box.y + box.height / 2 + 4, 11, theme.text, negative ? { anchor: 'end' } : {});
      else label(text, box.x + box.width / 2, negative ? box.y + box.height + 12 : box.y - 4);
    };
    if (buckets) {
      counts.forEach((all, s) => all.forEach((count, i) => {
        const [low, high] = [i, i + 1].map((edge) => displayText(Number((buckets.start + edge * buckets.width).toPrecision(12))));
        draw(s, plot.x + ((i + 0.5) / buckets.count) * plot.width, 0, count, true, () => [`${low} to ${high}`, `${several ? data.series[s].name : 'Count'}: ${count}`], String(count));
      }));
    } else {
      const last = new Map<string, number>();
      if (stacked) plotted.forEach(({ points }, s) => points.forEach(({ index, y }) => y !== 0 && last.set(`${index} ${y < 0}`, s)));
      plotted.forEach(({ points, format }, s) => points.forEach((each) => {
        const [from, to] = spans.get(`${s} ${each.index}`) ?? [zero, each.y];
        const middle = (isBar ? plot.y : plot.x) + (each.index + 0.5) * bandWidth;
        draw(s, middle, from, to, !stacked || last.get(`${each.index} ${each.y < 0}`) === s, () => describe(s, each), displayText(each.y, format));
      }));
    }
    // The baseline, over the bars' square ends.
    if (isBar) vLine(across(scale, zero), theme.axis);
    else hLine(upward(zero), theme.axis);
  } else {
    hLine(plotBottom, theme.axis);
    if (type === 'scatter') vLine(plot.x, theme.axis);
  }

  const errorBar = (s: number, x: number, y: number, point: { xError: number; yError: number; x: number; y: number }): void => {
    const d: string[] = [];
    if (point.yError) {
      const scale = isBar ? horizontal! : vertical;
      const ends = [point.y - point.yError, point.y + point.yError].map((value) => {
        const inside = Math.max(scale.min, Math.min(scale.max, value));
        return { at: isBar ? across(scale, inside) : upward(inside), isWhole: inside === value };
      });
      if (isBar) d.push(`M${ends[0].at} ${y}H${ends[1].at}`, ...ends.filter(({ isWhole }) => isWhole).map(({ at }) => `M${at} ${y - 4}v8`));
      else d.push(`M${x} ${ends[0].at}V${ends[1].at}`, ...ends.filter(({ isWhole }) => isWhole).map(({ at }) => `M${x - 4} ${at}h8`));
    }
    if (point.xError && horizontal && !isBar) {
      const ends = [point.x - point.xError, point.x + point.xError].map((value) => {
        const inside = Math.max(horizontal.min, Math.min(horizontal.max, value));
        return { at: across(horizontal, inside), isWhole: inside === value };
      });
      d.push(`M${ends[0].at} ${y}H${ends[1].at}`, ...ends.filter(({ isWhole }) => isWhole).map(({ at }) => `M${at} ${y - 4}v8`));
    }
    if (d.length) shapes.push({ kind: 'path', d: d.join(''), stroke: hasBars ? theme.text : colors[s], width: 1.5 });
  };

  if ((type === 'column' || isBar) && !stacked) {
    const n = data.series.length;
    const slot = Math.min(BAR, (bandWidth * 0.8) / n);
    plotted.forEach(({ points }, s) => points.forEach((each) => {
      const middle = (isBar ? plot.y : plot.x) + (each.index + 0.5) * bandWidth + (s - n / 2 + 0.5) * slot - (n > 1 ? GAP / 2 : 0);
      errorBar(s, middle, middle, each);
    }));
  }

  trends.forEach((found, s) => {
    const { points } = plotted[s];
    if (!found || !points.length) return;
    const from = points.reduce((low, { x }) => Math.min(low, x), Infinity);
    const to = points.reduce((high, { x }) => Math.max(high, x), -Infinity);
    const straight = chart.series[s].trend!.type === 'linear' && !xLog && !yAxis.log;
    const steps = straight ? 1 : 120;
    let drawing = false;
    const d = Array.from({ length: steps + 1 }, (_, i) => {
      const x = xLog ? from * (to / from) ** (i / steps) : from + ((to - from) * i) / steps;
      const y = found.at(x);
      if (!Number.isFinite(y) || (yAxis.log && y <= 0)) {
        drawing = false;
        return '';
      }
      const command = drawing ? 'L' : 'M';
      drawing = true;
      return `${command}${xAt(x).toFixed(2)} ${Math.max(-1e5, Math.min(1e5, upward(y))).toFixed(2)}`;
    }).join('');
    shapes.push({ kind: 'path', d, stroke: hasBars ? theme.text : colors[s], width: 2, clip: plot });
  });

  if (type === 'scatter' || type === 'line') {
    plotted.forEach(({ points }, s) => {
      const options = chart.series[s];
      const placed = points.map((each) => ({ each, x: xAt(each.x), y: upward(each.y) })).filter(({ x }) => Number.isFinite(x));
      const seen = placed.filter(({ x, y }) => inPlot(x, y));
      if (options.joined ?? type === 'line') {
        const line = type === 'line' && data.isNumeric ? [...placed].sort((a, b) => a.x - b.x) : placed;
        let before = -2;
        const d = line.map(({ each, x, y }) => {
          // A missing value leaves a gap.
          const joins = each.index === before + 1 || (data.isNumeric && before !== -2);
          before = each.index;
          return `${joins ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
        }).join('');
        shapes.push({ kind: 'path', d, stroke: colors[s], width: 2, clip: plot });
      }
      for (const { each, x, y } of seen) errorBar(s, x, y, each);
      const size = options.pointSize ?? (type === 'scatter' ? 8 : 0);
      // A point with no neighbours would be a line of no length.
      const alone = new Set(type === 'line' && size === 0 ? points.filter(({ index }) => !points.some((other) => Math.abs(other.index - index) === 1)).map(({ index }) => index) : []);
      const dots = size > 0 ? seen : seen.filter(({ each }) => alone.has(each.index));
      if (dots.length) {
        const shape = seriesShape(options, s);
        const d = dots.map(({ x, y }) => pointPath(shape, x, y, (size || 7) / 2)).join('');
        shapes.push(shape === 'cross' || shape === 'plus' ? { kind: 'path', d, stroke: colors[s], width: 2 } : { kind: 'path', d, fill: colors[s], halo: theme.surface });
      }
      for (const { each, x, y } of seen) {
        marks.push({ x, y, color: colors[s], lines: () => describe(s, each) });
        if (options.labels) label(displayText(each.y, data.series[s].format), x, y - 8);
      }
    });
  }

  inside?.();
  return scene;
};

const pieSlices = (data: ChartData, theme: ChartTheme): { label: string; value: number; color: string }[] => {
  const all = data.series[0].points.filter(({ y }) => y > 0).map(({ index, y }) => ({ label: data.labels[index] || `Row ${index + 1}`, value: y, index }));
  // Past the last colour the smallest slices become one, so no colour is used twice.
  const kept = new Set([...all].sort((a, b) => b.value - a.value).slice(0, all.length > MAX_SLICES ? MAX_SLICES - 1 : MAX_SLICES).map(({ index }) => index));
  const rest = all.filter(({ index }) => !kept.has(index));
  return [
    ...all.filter(({ index }) => kept.has(index)).map(({ label, value }, i) => ({ label, value, color: theme.series[i] })),
    ...(rest.length ? [{ label: `Other (${rest.length})`, value: rest.reduce((sum, { value }) => sum + value, 0), color: theme.muted }] : []),
  ];
};

const escapeXml = (text: string): string => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
const FONT = 'Arial, "Liberation Sans", Helvetica, sans-serif';

/** The picture as SVG text. Colours are written out, so it looks the same anywhere. */
export const sceneSvg = ({ width, height, shapes, summary }: Scene, surface: string): string => {
  const n = (value: number): string => String(Math.round(value * 100) / 100);
  const body = shapes.map((shape) => {
    switch (shape.kind) {
      case 'line': {
        // Hairlines sit on whole pixels, or they blur.
        const nudge = shape.width === 1 ? (value: number): string => String(Math.round(value - 0.5) + 0.5) : n;
        return `<line x1="${nudge(shape.x1)}" y1="${nudge(shape.y1)}" x2="${nudge(shape.x2)}" y2="${nudge(shape.y2)}" stroke="${escapeXml(shape.color)}" stroke-width="${shape.width}"/>`;
      }
      case 'path': {
        const stroke = shape.halo ?? shape.stroke;
        const path = `<path d="${shape.d}" fill="${escapeXml(shape.fill ?? 'none')}"${stroke ? ` stroke="${escapeXml(stroke)}" stroke-width="${shape.halo ? 3 : (shape.width ?? 1)}" stroke-linejoin="round"` : ''}${shape.halo ? ' paint-order="stroke"' : ''}/>`;
        if (!shape.clip) return path;
        const { x, y, width: w, height: h } = shape.clip;
        const box = [x, y, w, h].map(n);
        return `<svg x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}" viewBox="${box.join(' ')}" overflow="hidden">${path}</svg>`;
      }
      case 'text':
        return `<text x="${n(shape.x)}" y="${n(shape.y)}" font-size="${shape.size}" fill="${escapeXml(shape.color)}"${shape.bold ? ' font-weight="700"' : ''}${shape.anchor ? ` text-anchor="${shape.anchor}"` : ''}${shape.rotate ? ` transform="rotate(${shape.rotate} ${n(shape.x)} ${n(shape.y)})"` : ''}>${escapeXml(shape.text)}</text>`;
      case 'box':
        return `<rect x="${n(shape.box.x)}" y="${n(shape.box.y)}" width="${n(shape.box.width)}" height="${n(shape.box.height)}" fill="${escapeXml(shape.fill)}"/>`;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(summary)}" font-family="${escapeXml(FONT)}"><rect width="${width}" height="${height}" fill="${escapeXml(surface)}"/>${body.join('')}</svg>`;
};
