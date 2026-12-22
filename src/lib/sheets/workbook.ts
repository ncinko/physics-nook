/**
 * The workbook as plain data: what a person typed, never what it works out to.
 * Cell objects are never changed in place, so undo can keep the old ones.
 */
import type { CellRange } from './address.ts';
import { cellKey } from './address.ts';
import { parseInput, parseNumberText } from './parseInput.ts';
import { formatNumber } from './numberFormat.ts';
import { numberToText } from './values.ts';

export interface CellStyle {
  /** Number format pattern; absent means Automatic. */
  numberFormat?: string;
}

export interface Cell {
  /** Formula text starting with "=". A cell has `f` or `v`, never both. */
  f?: string;
  v?: number | string | boolean;
  style?: CellStyle;
}

/** A row or column that differs from the default. */
export interface LineInfo {
  /** Height or width in pixels. */
  size?: number;
  hidden?: boolean;
}

export interface Sheet {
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

/** The cell that results from typing `text` over `previous`; null leaves nothing behind. */
export const cellFromInput = (text: string, previous?: Cell): Cell | null => {
  const input = parseInput(text);
  const style = previous?.style;
  if (!input) return style ? { style } : null;
  const { format, ...content } = input;
  // Typing 5 into a cell that shows percentages means 5%.
  if (typeof content.v === 'number' && !format && style?.numberFormat?.includes('%')) content.v = Number(`${content.v}e-2`) || content.v / 100;
  const numberFormat = style?.numberFormat ?? format;
  const newStyle = numberFormat === undefined ? style : { ...style, numberFormat };
  return { ...content, ...(newStyle ? { style: newStyle } : {}) };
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
    if (format) {
      // Show 5% and 3/14/2024 as typed, unless that would lose digits.
      const shown = formatNumber(v, format);
      const back = parseNumberText(shown);
      if (back?.format && back.value === v && !/e/i.test(shown)) return shown;
    }
    const short = numberToText(v);
    return Number(short) === v ? short : String(v);
  }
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
  sheets: (Omit<Sheet, 'cells' | 'rowInfo' | 'colInfo'> & {
    cells: [number, Cell][];
    rowInfo: [number, LineInfo][];
    colInfo: [number, LineInfo][];
  })[];
}

export const serializeWorkbook = (workbook: Workbook): string =>
  JSON.stringify({
    version: FILE_VERSION,
    ...workbook,
    sheets: workbook.sheets.map((sheet) => ({
      ...sheet,
      cells: [...sheet.cells],
      rowInfo: [...sheet.rowInfo],
      colInfo: [...sheet.colInfo],
    })),
  } satisfies WorkbookFile);

export const parseWorkbook = (text: string): Workbook => {
  const file = JSON.parse(text) as WorkbookFile;
  if (file.version !== FILE_VERSION) throw new Error(`Unknown workbook version ${file.version}`);
  return {
    title: file.title,
    names: file.names,
    sheets: file.sheets.map((sheet) => ({
      ...sheet,
      cells: new Map(sheet.cells),
      rowInfo: new Map(sheet.rowInfo),
      colInfo: new Map(sheet.colInfo),
    })),
  };
};
