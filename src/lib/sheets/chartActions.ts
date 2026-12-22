/** Making and changing charts. */
import { cellKey, quoteSheetName, rangeName } from './address.ts';
import type { CellRange } from './address.ts';
import { chartSource } from './chartData.ts';
import { CHART_HEIGHT, CHART_WIDTH, MIN_CHART_HEIGHT, MIN_CHART_WIDTH } from './chartTypes.ts';
import type { Chart, ChartSeries, ChartType } from './chartTypes.ts';
import { dataRange } from './dataActions.ts';
import { hasHeadings } from './dataTools.ts';
import type { Engine } from './engine.ts';
import { isDatePattern } from './numberFormat.ts';
import { refText } from './rewrite.ts';
import { FormulaSyntaxError, parseFormula } from './parser.ts';
import type { Session } from './session.ts';
import { findSheet } from './workbook.ts';

/** "b2:b9" as a chart keeps it, "=$B$2:$B$9"; null when it is not a range that exists. */
export const chartRef = (session: Session, text: string): string | null => {
  const trimmed = text.trim().replace(/^=/, '');
  const { names, sheets } = session.workbook;
  const named = names.find(({ name }) => name.toLowerCase() === trimmed.toLowerCase());
  if (named?.range) return refTo(named.range, named.sheetId === session.activeSheetId ? undefined : sheets.find(({ id }) => id === named.sheetId)?.name);
  try {
    const { ast } = parseFormula(`=${trimmed}`);
    if (ast.type !== 'ref') return null;
    const fix = ({ row, col }: typeof ast.a): typeof ast.a => ({ row, col, absRow: true, absCol: true });
    const formula = `=${refText({ sheet: ast.sheet && (sheets.find(({ name }) => name.toLowerCase() === ast.sheet!.toLowerCase())?.name ?? ast.sheet), a: fix(ast.a), ...(ast.b ? { b: fix(ast.b) } : {}) })}`;
    return chartSource(session.engine, session.activeSheetId, formula) ? formula : null;
  } catch (error) {
    if (error instanceof FormulaSyntaxError) return null;
    throw error;
  }
};

/** A stored reference as it is shown in a field. */
export const chartRefText = (formula: string): string => formula.slice(1).replace(/\$/g, '');

const refTo = (range: CellRange, sheet?: string): string =>
  `=${sheet === undefined ? '' : `${quoteSheetName(sheet)}!`}${rangeName(range).replace(/[A-Z]+|\d+/g, '$$$&')}`;

interface Suggestion {
  type: ChartType;
  labels: string | null;
  headings: boolean;
  series: ChartSeries[];
}

/** Splits a table into x values and series. Without `byRows` the longer side runs along x. */
export const suggestChart = (engine: Engine, sheetId: string, range: CellRange, { byRows, sheetName, type, cols }: { byRows?: boolean; sheetName?: string; type?: ChartType; /** Only these columns. */ cols?: ReadonlySet<number> } = {}): Suggestion => {
  const height = range.r2 - range.r1 + 1;
  const width = range.c2 - range.c1 + 1;
  const across = !cols && (byRows ?? (width > height && width > 2));
  const allLines = Array.from({ length: across ? height : width }, (_, i): CellRange =>
    across ? { ...range, r1: range.r1 + i, r2: range.r1 + i } : { ...range, c1: range.c1 + i, c2: range.c1 + i });
  const lines = cols ? allLines.filter(({ c1 }) => cols.has(c1)) : allLines;
  const isNumberIn = (line: CellRange, skip: number): boolean => {
    let numbers = 0;
    let others = 0;
    engine.eachValue(sheetId, line, (value, row, col) => {
      if ((across ? col - line.c1 : row - line.r1) < skip) return;
      if (typeof value === 'number') numbers += 1;
      else others += 1;
    });
    return numbers > 0 && numbers >= others;
  };
  const headings = across
    ? width > 1 && lines.some((line) => typeof engine.value(sheetId, line.r1, line.c1) === 'string' && isNumberIn(line, 1)) && lines.every((line) => typeof engine.value(sheetId, line.r1, line.c1) !== 'number')
    : hasHeadings(engine, sheetId, range);
  const skip = headings ? 1 : 0;
  const numeric = lines.map((line) => isNumberIn(line, skip));
  // Nothing to plot yet: a chart that asks for its cells.
  if (!numeric.some(Boolean)) return { type: type ?? 'scatter', labels: null, headings: true, series: [] };
  const sheet = findSheet(engine.workbook, sheetId);
  const format = sheet.cells.get(cellKey(range.r1 + (across ? 0 : skip), range.c1 + (across ? skip : 0)))?.style?.numberFormat;
  const isDate = format !== undefined && isDatePattern(format);
  const hasLabels = lines.length > 1 && numeric.slice(1).some(Boolean) && type !== 'histogram';
  const chosen = type ?? (!hasLabels ? 'histogram' : !numeric[0] ? 'column' : isDate ? 'line' : 'scatter');
  const values = lines.slice(hasLabels ? 1 : 0).filter((_, i) => numeric[i + (hasLabels ? 1 : 0)]);
  return {
    type: chosen,
    labels: hasLabels ? refTo(lines[0], sheetName) : null,
    headings,
    series: values.map((line) => ({ values: refTo(line, sheetName) })),
  };
};

const save = (session: Session, name: string, charts: readonly Chart[]): boolean =>
  session.run(name, { type: 'setFeatures', sheetId: session.activeSheetId, features: { charts } }, session.selection);

export const findChart = (session: Session, id: string | null): Chart | null => session.sheet.charts.find((chart) => chart.id === id) ?? null;

/** A narrower chart than this goes under the table instead of beside it. */
const SMALLEST_BESIDE = 380;

/** Columns picked apart from each other with Ctrl, as one range and the columns in it; null for any other selection. */
const pickedColumns = (session: Session): { range: CellRange; cols: Set<number> } | null => {
  const { ranges } = session.selection;
  const [{ r1, r2 }] = ranges;
  if (ranges.length < 2 || r1 === r2 || ranges.some((range) => range.r1 !== r1 || range.r2 !== r2)) return null;
  const cols = new Set(ranges.flatMap(({ c1, c2 }) => Array.from({ length: c2 - c1 + 1 }, (_, i) => c1 + i)));
  const { r2: end } = dataRange(session);
  return { range: { r1, r2: end, c1: Math.min(...cols), c2: Math.max(...cols) }, cols };
};

/** A chart of the selected cells, or of the table around the active one. `view` is the room on screen. */
export const addChart = (session: Session, view: { width: number; height: number } = { width: 1200, height: 700 }): Chart => {
  const picked = pickedColumns(session);
  const range = picked?.range ?? dataRange(session);
  const { shape, sheet, engine } = session;
  // Beside the table when there is room, and otherwise under it.
  // The selection may be two columns of a wider table.
  const table = session.dataBlock({ row: range.r1, col: range.c1 });
  const lastCol = Math.max(range.c2, table.c2);
  const lastRow = Math.max(range.r2, table.r2);
  const end = shape.cols.offset(lastCol) + shape.cols.size(lastCol);
  const room = Math.round(view.width) - end - 24;
  const isBeside = room >= SMALLEST_BESIDE && lastCol + 1 < sheet.cols;
  const width = Math.max(MIN_CHART_WIDTH, Math.min(CHART_WIDTH, isBeside ? room : Math.round(view.width) - 24));
  const height = Math.max(MIN_CHART_HEIGHT, Math.min(CHART_HEIGHT, Math.round(view.height) - 24, isBeside ? Math.round((width * 2) / 3) : CHART_HEIGHT));
  const chart: Chart = {
    id: crypto.randomUUID(),
    ...suggestChart(engine, sheet.id, range, { cols: picked?.cols }),
    ...(isBeside ? { row: range.r1, col: lastCol + 1, dx: 20, dy: 4 } : { row: Math.min(sheet.rows - 1, lastRow + 2), col: range.c1, dx: 8, dy: 4 }),
    width, height, xAxis: {}, yAxis: {},
  };
  save(session, 'insert chart', [...sheet.charts, chart]);
  session.selectChart(chart.id);
  return chart;
};

/** Changes one chart. An `undefined` puts a setting back to automatic. */
export const updateChart = (session: Session, id: string, changes: Partial<Chart>, name = 'edit chart'): boolean =>
  save(session, name, session.sheet.charts.map((chart) => (chart.id === id ? withChanges(chart, changes) : chart)));

/** `undefined` is left out, so that a saved and reopened chart is the same. */
export const withChanges = <T extends object>(item: T, changes: Partial<T>): T =>
  Object.fromEntries(Object.entries({ ...item, ...changes }).filter(([, value]) => value !== undefined)) as T;

export const removeChart = (session: Session, id: string): void => {
  save(session, 'delete chart', session.sheet.charts.filter((chart) => chart.id !== id));
};

/** Puts the corner of a chart at a place given in pixels from the first cell. */
export const placeChart = (session: Session, id: string, box: { x: number; y: number; width: number; height: number }, name: string): void => {
  const { rows, cols } = session.shape;
  const x = Math.max(0, Math.min(cols.total - 20, box.x));
  const y = Math.max(0, Math.min(rows.total - 20, box.y));
  const col = cols.at(x);
  const row = rows.at(y);
  updateChart(session, id, {
    row, col, dx: Math.round(x - cols.offset(col)), dy: Math.round(y - rows.offset(row)),
    width: Math.max(MIN_CHART_WIDTH, Math.round(box.width)), height: Math.max(MIN_CHART_HEIGHT, Math.round(box.height)),
  }, name);
};

export const chartPlace = (session: Session, { row, col, dx, dy }: Chart): { x: number; y: number } => {
  const { rows, cols } = session.shape;
  return { x: cols.offset(col) + Math.min(dx, Math.max(0, cols.size(col))), y: rows.offset(row) + Math.min(dy, Math.max(0, rows.size(row))) };
};

/**
 * How a chart moves beside frozen lines. It stays when they hold all of it. One that
 * only starts in them scrolls over them, and the others pass under them.
 */
export type Pane = 'stays' | 'over' | 'under';
export const chartPane = (session: Session, chart: Chart): { row: Pane; col: Pane } => {
  const { sheet: { frozenRows, frozenCols }, shape: { rows, cols } } = session;
  const { x, y } = chartPlace(session, chart);
  const pane = (start: number, end: number, frozen: number): Pane => (end <= frozen ? 'stays' : start < frozen ? 'over' : 'under');
  return { row: pane(y, y + chart.height, rows.offset(frozenRows)), col: pane(x, x + chart.width, cols.offset(frozenCols)) };
};

/** Another chart like this one. From another sheet, its references are made to name that sheet. */
export const pasteChart = (session: Session, chart: Chart, fromSheetId: string): void => {
  const isHere = fromSheetId === session.activeSheetId;
  const from = session.workbook.sheets.find(({ id }) => id === fromSheetId);
  const name = (formula: string): string => {
    if (isHere || !from) return formula;
    try {
      const { ast } = parseFormula(formula);
      return ast.type === 'ref' && ast.sheet === undefined ? `=${refText({ ...ast, sheet: from.name })}` : formula;
    } catch {
      return formula;
    }
  };
  const bars = (error: ChartSeries['xError']): ChartSeries['xError'] => (error?.type === 'cells' ? { ...error, source: name(error.source) } : error);
  const place = isHere ? { dx: chart.dx + 24, dy: chart.dy + 24, row: chart.row, col: chart.col } : { ...session.selection.active, dx: 8, dy: 4 };
  const { x, y } = chartPlace(session, { ...chart, ...place });
  const copy: Chart = {
    ...chart, ...place, id: crypto.randomUUID(), labels: chart.labels && name(chart.labels),
    series: chart.series.map((series) => withChanges(series, { values: name(series.values), xError: bars(series.xError), yError: bars(series.yError) })),
  };
  session.transact('paste chart', () => {
    save(session, 'paste chart', [...session.sheet.charts, copy]);
    if (isHere) placeChart(session, copy.id, { x: x + 24, y: y + 24, width: copy.width, height: copy.height }, 'paste chart');
  });
  session.selectChart(copy.id);
};

export interface ChartArea {
  range: CellRange;
  sheetId: string;
  byRows: boolean;
}

/** The block of cells behind a chart, when they all lie on one sheet. */
export const chartArea = (session: Session, chart: Chart): ChartArea | null => {
  const sources = [...(chart.labels ? [chart.labels] : []), ...chart.series.map(({ values }) => values)].map((formula) => chartSource(session.engine, session.activeSheetId, formula));
  const [first] = sources;
  if (!first || sources.some((source) => source?.sheet !== first.sheet)) return null;
  const range = { ...first.range };
  for (const source of sources) {
    range.r1 = Math.min(range.r1, source!.range.r1);
    range.c1 = Math.min(range.c1, source!.range.c1);
    range.r2 = Math.max(range.r2, source!.range.r2);
    range.c2 = Math.max(range.c2, source!.range.c2);
  }
  return { range, sheetId: first.sheet.id, byRows: first.range.c2 > first.range.c1 };
};

/** Plots another block of cells, keeping the looks of the series that were there. */
export const setChartArea = (session: Session, chart: Chart, formula: string, byRows?: boolean): void => {
  const source = chartSource(session.engine, session.activeSheetId, formula);
  if (!source) return;
  const sheetName = source.sheet.id === session.activeSheetId ? undefined : source.sheet.name;
  // A whole column would otherwise read as one long table.
  const used = session.engine.usedSize(source.sheet.id);
  const range = { ...source.range, r2: Math.max(source.range.r1, Math.min(source.range.r2, used.rows - 1)), c2: Math.max(source.range.c1, Math.min(source.range.c2, used.cols - 1)) };
  const { labels, headings, series } = suggestChart(session.engine, source.sheet.id, range, { byRows, sheetName, type: chart.series.length ? chart.type : undefined });
  updateChart(session, chart.id, {
    labels, headings,
    series: series.map((one, i) => {
      const { values: _values, name: _name, xError, yError, ...looks } = chart.series[i] ?? { values: '' };
      return withChanges({ ...looks, ...one } as ChartSeries, { xError: xError?.type === 'cells' ? undefined : xError, yError: yError?.type === 'cells' ? undefined : yError });
    }),
  });
};

/** The cells behind a chart that are on the active sheet, to be outlined in the grid. */
export const chartRanges = (session: Session, chart: Chart): CellRange[] =>
  [...(chart.labels ? [chart.labels] : []), ...chart.series.flatMap(({ values, xError, yError }) => [values, ...[xError, yError].flatMap((bars) => (bars?.type === 'cells' ? [bars.source] : []))])]
    .flatMap((formula) => {
      const source = chartSource(session.engine, session.activeSheetId, formula);
      return source?.sheet.id === session.activeSheetId ? [source.range] : [];
    });
