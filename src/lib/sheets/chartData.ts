/** Reads the cells a chart points at, and tells which of them cannot be plotted. */
import { cellKey, cellName } from './address.ts';
import type { CellRange } from './address.ts';
import type { Chart, ErrorBars } from './chartTypes.ts';
import { displayText } from './display.ts';
import type { Engine } from './engine.ts';
import { FormulaSyntaxError, parseFormula } from './parser.ts';
import { refRange } from './rewrite.ts';
import type { Scalar } from './values.ts';
import type { Sheet } from './workbook.ts';

export interface ChartPoint {
  /** Position among the categories, from 0. */
  index: number;
  x: number;
  y: number;
  xError: number;
  yError: number;
}

export interface SeriesData {
  name: string;
  points: ChartPoint[];
  format?: string;
}

export interface ChartData {
  /** Heading of the x values or categories. */
  labelName: string;
  labels: string[];
  /** x is a quantity, not just a position in the list. */
  isNumeric: boolean;
  xFormat?: string;
  series: SeriesData[];
  /** What was left out, and why. */
  notes: string[];
}

export interface Source {
  sheet: Sheet;
  range: CellRange;
}

/** The cells of "=Sheet1!$A$1:$A$9", cut off where the data ends; null once they are deleted. */
export const chartSource = (engine: Engine, homeId: string, formula: string): Source | null => {
  try {
    const { ast } = parseFormula(formula);
    if (ast.type !== 'ref') return null;
    const { sheets } = engine.workbook;
    const sheet = ast.sheet === undefined ? sheets.find(({ id }) => id === homeId) : sheets.find(({ name }) => name.toLowerCase() === ast.sheet!.toLowerCase());
    if (!sheet) return null;
    const range = refRange(ast);
    return range.r1 < sheet.rows && range.c1 < sheet.cols ? { sheet, range: { ...range, r2: Math.min(range.r2, sheet.rows - 1), c2: Math.min(range.c2, sheet.cols - 1) } } : null;
  } catch (error) {
    if (error instanceof FormulaSyntaxError) return null;
    throw error;
  }
};

interface Entry {
  value: Scalar;
  hidden: boolean;
  address: string;
  shown: string;
}

interface List {
  heading: string;
  entries: Entry[];
  format?: string;
}

/** Takes the heading off a list. */
const withoutHeading = (list: List | null): List | null => list && { ...list, heading: list.entries[0]?.shown ?? '', entries: list.entries.slice(1) };

const readList = (engine: Engine, homeId: string, formula: string): List | null => {
  const source = chartSource(engine, homeId, formula);
  if (!source) return null;
  const { sheet, range } = source;
  const used = engine.usedSize(sheet.id);
  const entries: Entry[] = [];
  let format: string | undefined;
  for (let row = range.r1; row <= Math.min(range.r2, Math.max(used.rows - 1, range.r1)); row += 1) {
    for (let col = range.c1; col <= Math.min(range.c2, Math.max(used.cols - 1, range.c1)); col += 1) {
      const value = engine.value(sheet.id, row, col);
      const pattern = sheet.cells.get(cellKey(row, col))?.style?.numberFormat;
      if (typeof value === 'number') format ??= pattern;
      const line = sheet.rowInfo.get(row);
      entries.push({ value, hidden: line?.hidden === true || line?.filtered === true || sheet.colInfo.get(col)?.hidden === true, address: cellName(row, col), shown: displayText(value, pattern) });
    }
  }
  return { heading: '', entries, format };
};

export const readChart = (engine: Engine, homeId: string, chart: Chart): ChartData => {
  const notes: string[] = [];
  const read = (formula: string, what: string): List | null => {
    const list = readList(engine, homeId, formula);
    if (!list) notes.push(`The cells of ${what} no longer exist. Choose them again in Setup.`);
    return list;
  };
  const allLabels = chart.labels === null ? null : read(chart.labels, chart.type === 'scatter' ? 'the x values' : 'the labels');
  const allLists = chart.series.map((series, i) => read(series.values, `series ${i + 1}`));
  const allErrors = chart.series.map(({ xError, yError }, i) =>
    [xError, yError].map((bars) => (bars?.type === 'cells' ? read(bars.source, `the error bars of series ${i + 1}`) : null)));

  // B2:B9 beside A1:A9 was chosen without its heading. Taking one off would shift every value to the wrong row.
  const longest = Math.max(0, ...[allLabels, ...allLists].map((list) => list?.entries.length ?? 0));
  const startsWithNumber = (list: List | null): boolean => typeof list?.entries[0]?.value === 'number';
  const trim = (list: List | null): List | null => (chart.headings && !(list?.entries.length === longest - 1 && startsWithNumber(list)) ? withoutHeading(list) : list);
  const labels = trim(allLabels);
  const lists = allLists.map(trim);
  // An uncertainty that is a number is never a heading.
  const errorLists = allErrors.map((pair) => pair.map((list) => (chart.headings && !startsWithNumber(list) ? withoutHeading(list) : list)));

  const isScatter = chart.type === 'scatter';
  const filled = labels?.entries.filter(({ value, hidden }) => value !== null && !hidden) ?? [];
  const isNumeric = isScatter || (chart.type === 'line' && !chart.textLabels && filled.length > 0 && filled.every(({ value }) => typeof value === 'number'));

  // Rows that are hidden or filtered out are not plotted. The rest keep their order.
  const length = Math.max(0, ...lists.map((list) => list?.entries.length ?? 0), labels?.entries.length ?? 0);
  const places: number[] = [];
  for (let i = 0; i < length; i += 1) {
    const cells = [labels, ...lists].flatMap((list) => list?.entries[i] ?? []);
    if (!cells.some(({ hidden }) => hidden)) places.push(i);
  }
  // Empty lines at the end of a long range are not categories.
  while (places.length && ![labels, ...lists].some((list) => (list?.entries[places[places.length - 1]]?.value ?? null) !== null)) places.pop();

  const skipped: Entry[] = [];
  const skip = (entry: Entry | undefined): void => {
    if (entry && entry.value !== null && entry.value !== '' && !skipped.some(({ address }) => address === entry.address)) skipped.push(entry);
  };
  const size = (bars: ErrorBars | undefined, list: List | null, i: number, value: number): number => {
    if (!bars) return 0;
    if (bars.type === 'percent') return Math.abs(value * bars.value) / 100;
    const amount = bars.type === 'constant' ? bars.value : list?.entries[i]?.value;
    return typeof amount === 'number' ? Math.abs(amount) : 0;
  };

  const series = lists.map((list, s): SeriesData => {
    const { name, xError, yError } = chart.series[s];
    const points: ChartPoint[] = [];
    places.forEach((i, index) => {
      const entry = list?.entries[i];
      const label = labels?.entries[i];
      if (typeof entry?.value !== 'number') {
        skip(entry);
        return;
      }
      const x = isNumeric && labels ? label?.value : index + 1;
      if (typeof x !== 'number') {
        skip(label);
        return;
      }
      points.push({ index, x, y: entry.value, xError: size(xError, errorLists[s][0], i, x), yError: size(yError, errorLists[s][1], i, entry.value) });
    });
    [xError, yError].forEach((bars, axis) => {
      const amounts = errorLists[s][axis];
      if (bars?.type !== 'cells' || !amounts) return;
      const missing = points.filter(({ index }) => typeof amounts.entries[places[index]]?.value !== 'number').length;
      if (missing) notes.push(`${missing} ${missing === 1 ? 'point has' : 'points have'} no number in the uncertainty cells, so ${missing === 1 ? 'it has' : 'they have'} no error bar.`);
    });
    return { name: name || list?.heading || `Series ${s + 1}`, points, format: list?.format };
  });

  if (skipped.length) {
    const [{ address, shown }] = skipped;
    const more = skipped.length > 1 ? ` and ${skipped.length - 1} more ${skipped.length === 2 ? 'cell' : 'cells'}` : '';
    notes.push(`${address} (${shown})${more} ${skipped.length > 1 ? 'are' : 'is'} not a number, so ${skipped.length > 1 ? 'those points are' : 'that point is'} left out.`);
  }
  return {
    labelName: labels?.heading ?? '',
    labels: places.map((i, index) => (labels ? (labels.entries[i]?.shown ?? '') : String(index + 1))),
    isNumeric,
    xFormat: labels?.format,
    series,
    notes,
  };
};
