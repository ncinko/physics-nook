/**
 * The workbook as plain data: what a person typed, never what it works out to.
 * Cell objects are never changed in place, so undo can keep the old ones.
 */
import type { CellRange } from './address.ts';
import { cellKey } from './address.ts';
import type { Chart } from './chartTypes.ts';
import type { Condition } from './conditions.ts';
import { parseInput, parseNumberText } from './parseInput.ts';
import type { ParsedInput } from './parseInput.ts';
import { formatNumber } from './numberFormat.ts';
import { numberToText } from './values.ts';

export type BorderStyle = 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double';
export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface Border {
  style: BorderStyle;
  color: string;
}

export interface CellStyle {
  /** Number format pattern; absent means Automatic. */
  numberFormat?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  fill?: string;
  font?: string;
  /** In points. */
  size?: number;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  wrap?: 'wrap' | 'clip';
  /** Degrees, upwards positive. */
  rotate?: number;
  borders?: Partial<Record<Side, Border>>;
}

/** What a cell accepts. */
export type InputRule = { strict: boolean; help?: string } & (
  | { type: 'checkbox' }
  | { type: 'list'; options: string[] }
  /** The choices come from cells, written as a formula: "=$A$1:$A$5". */
  | { type: 'range'; source: string }
  | { type: 'condition'; condition: Condition }
);

export interface Cell {
  /** Formula text starting with "=". A cell has `f` or `v`, never both. */
  f?: string;
  v?: number | string | boolean;
  style?: CellStyle;
  note?: string;
  link?: string;
  rule?: InputRule;
}

/** A row or column that differs from the default. */
export interface LineInfo {
  /** Height or width in pixels. */
  size?: number;
  hidden?: boolean;
  /** Hidden by the filter. */
  filtered?: boolean;
}

export type ScalePoint = { at: 'min' | 'max' | 'number' | 'percentile'; value?: number; color: string };

export type ConditionalFormat = { id: string; ranges: CellRange[] } & (
  | { type: 'single'; condition: Condition; style: Pick<CellStyle, 'bold' | 'italic' | 'underline' | 'strike' | 'color' | 'fill'> }
  | { type: 'scale'; min: ScalePoint; mid?: ScalePoint; max: ScalePoint }
);

export interface Banding {
  range: CellRange;
  header: string | null;
  first: string;
  second: string;
}

export interface FilterColumn {
  col: number;
  /** Values that are hidden, as shown in the cells. */
  hidden?: string[];
  condition?: Condition;
}

export interface Filter {
  /** The first row holds the headings. */
  range: CellRange;
  columns: FilterColumn[];
}

/** Cells that cannot be changed, for lessons. */
export interface Lock {
  range: CellRange;
  message: string;
}

/** Everything on a sheet that belongs to a range and not to a single cell. Replaced as a whole, never changed in place. */
export interface SheetFeatures {
  merges: readonly CellRange[];
  /** The first that applies wins. */
  formats: readonly ConditionalFormat[];
  banding: readonly Banding[];
  filter: Filter | null;
  locks: readonly Lock[];
  /** The last is in front. */
  charts: readonly Chart[];
  gridlines: boolean;
}

export interface Sheet extends SheetFeatures {
  id: string;
  name: string;
  rows: number;
  cols: number;
  /** Keyed by cellKey(row, col). */
  cells: Map<number, Cell>;
  rowInfo: Map<number, LineInfo>;
  colInfo: Map<number, LineInfo>;
  frozenRows: number;
  frozenCols: number;
  /** Tab colour. */
  color: string | null;
}

export interface NamedRange {
  name: string;
  sheetId: string;
  /** null once every cell it covered has been deleted. */
  range: CellRange | null;
}

export interface Workbook {
  title: string;
  sheets: Sheet[];
  names: NamedRange[];
}

export const PLAIN_TEXT = '@';
export const DEFAULT_ROWS = 1000;
export const DEFAULT_COLS = 26;
/** As far as the interface lets a sheet grow. */
export const MAX_SHEET_ROWS = 50_000;
export const MAX_SHEET_COLS = 702;

export const createSheet = (id: string, name: string, rows = DEFAULT_ROWS, cols = DEFAULT_COLS): Sheet => ({
  id,
  name,
  rows,
  cols,
  cells: new Map(),
  rowInfo: new Map(),
  colInfo: new Map(),
  frozenRows: 0,
  frozenCols: 0,
  color: null,
  merges: [],
  formats: [],
  banding: [],
  filter: null,
  locks: [],
  charts: [],
  gridlines: true,
});

export const createWorkbook = (title = 'Untitled spreadsheet'): Workbook => ({
  title,
  sheets: [createSheet('s1', 'Sheet1')],
  names: [],
});

export const findSheet = (workbook: Workbook, id: string): Sheet => {
  const sheet = workbook.sheets.find((candidate) => candidate.id === id);
  if (!sheet) throw new Error(`No sheet with id ${id}`);
  return sheet;
};

/** A separate copy that shares only the cell objects, which never change. */
export const copySheet = (sheet: Sheet, changes: Partial<Sheet> = {}): Sheet => ({
  ...sheet,
  cells: new Map(sheet.cells),
  rowInfo: new Map(sheet.rowInfo),
  colInfo: new Map(sheet.colInfo),
  ...changes,
});

export const hasContent = (cell: Cell | undefined): cell is Cell =>
  cell !== undefined && (cell.f !== undefined || cell.v !== undefined);

/** What is left of a cell when its content is deleted. */
export const withoutContent = (cell: Cell | undefined): Cell | null => {
  if (!cell) return null;
  const { f: _f, v: _v, link: _link, ...rest } = cell;
  return Object.keys(rest).length ? rest : null;
};

/** The cell that results from typing `text` over `previous`; null leaves nothing behind. */
export const cellFromInput = (text: string, previous?: Cell): Cell | null => {
  const kept = withoutContent(previous);
  const style = previous?.style;
  // A cell formatted as plain text takes everything as it is typed.
  const input = style?.numberFormat === PLAIN_TEXT && text !== '' ? { v: text } : parseInput(text);
  if (!input) return kept;
  const { format, ...content } = input as ParsedInput;
  // Typing 5 into a cell that shows percentages means 5%.
  if (typeof content.v === 'number' && !format && style?.numberFormat?.includes('%')) content.v = Number(`${content.v}e-2`) || content.v / 100;
  const numberFormat = style?.numberFormat ?? format;
  const newStyle = numberFormat === undefined ? style : { ...style, numberFormat };
  return { ...kept, ...content, ...(newStyle ? { style: newStyle } : {}) };
};

/** What the editor shows for a cell, which types back in to the same cell. */
export const editText = (cell: Cell | undefined): string => {
  if (!cell) return '';
  if (cell.f !== undefined) return cell.f;
  const { v } = cell;
  if (v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') {
    const format = cell.style?.numberFormat;
    if (format?.includes('%')) {
      const percent = numberToText(Number((v * 100).toPrecision(15)));
      return `${percent}%`;
    }
    if (format && format !== PLAIN_TEXT) {
      // Show 5% and 3/14/2024 as typed, unless that would lose digits.
      const shown = formatNumber(v, format);
      const back = parseNumberText(shown);
      if (back?.format && back.value === v && !/e/i.test(shown)) return shown;
    }
    const short = numberToText(v);
    return Number(short) === v ? short : String(v);
  }
  if (cell.style?.numberFormat === PLAIN_TEXT) return v;
  const parsed = parseInput(v);
  return parsed?.v === v && !v.startsWith("'") ? v : `'${v}`;
};

export const setInput = (sheet: Sheet, row: number, col: number, text: string): void => {
  const key = cellKey(row, col);
  const cell = cellFromInput(text, sheet.cells.get(key));
  if (cell) sheet.cells.set(key, cell);
  else sheet.cells.delete(key);
};

const FILE_VERSION = 1;

interface WorkbookFile {
  version: number;
  title: string;
  names: NamedRange[];
  /** Each different style once; cells give its position. */
  styles: CellStyle[];
  sheets: (Omit<Sheet, 'cells' | 'rowInfo' | 'colInfo'> & {
    cells: [number, Omit<Cell, 'style'> & { style?: number }][];
    rowInfo: [number, LineInfo][];
    colInfo: [number, LineInfo][];
  })[];
}

export const serializeWorkbook = (workbook: Workbook): string => {
  const styles: CellStyle[] = [];
  const known = new Map<CellStyle, number>();
  const byText = new Map<string, number>();
  const styleIndex = (style: CellStyle): number => {
    let index = known.get(style);
    if (index === undefined) {
      const text = JSON.stringify(style);
      index = byText.get(text);
      if (index === undefined) byText.set(text, (index = styles.push(style) - 1));
      known.set(style, index);
    }
    return index;
  };
  const sheets = workbook.sheets.map((sheet) => ({
    ...sheet,
    cells: [...sheet.cells].map(([key, { style, ...rest }]): [number, Omit<Cell, 'style'> & { style?: number }] =>
      [key, style ? { ...rest, style: styleIndex(style) } : rest]),
    rowInfo: [...sheet.rowInfo],
    colInfo: [...sheet.colInfo],
  }));
  return JSON.stringify({ version: FILE_VERSION, title: workbook.title, names: workbook.names, styles, sheets } satisfies WorkbookFile);
};

export const parseWorkbook = (text: string): Workbook => {
  const file = JSON.parse(text) as WorkbookFile;
  if (file.version !== FILE_VERSION) throw new Error(`Unknown workbook version ${file.version}`);
  return {
    title: file.title,
    names: file.names,
    sheets: file.sheets.map((sheet) => ({
      ...sheet,
      // Workbooks saved before there were charts have none.
      charts: sheet.charts ?? [],
      cells: new Map(sheet.cells.map(([key, { style, ...rest }]): [number, Cell] => [key, style === undefined ? rest : { ...rest, style: file.styles[style] }])),
      rowInfo: new Map(sheet.rowInfo),
      colInfo: new Map(sheet.colInfo),
    })),
  };
};
