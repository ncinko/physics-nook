/** Sorting, cleaning and searching. Each returns the cells to change. */
import { cellKey, contains } from './address.ts';
import type { CellPos, CellRange } from './address.ts';
import type { CellChange } from './commands.ts';
import { displayText } from './display.ts';
import type { Engine } from './engine.ts';
import { meets } from './conditions.ts';
import { shiftFormula } from './rewrite.ts';
import { identityKey, sortCompare } from './values.ts';
import { cellFromInput, editText, findSheet, hasContent } from './workbook.ts';
import type { Cell, Filter, Sheet } from './workbook.ts';

export interface SortKey {
  col: number;
  ascending: boolean;
}

const shownAt = (engine: Engine, sheet: Sheet, row: number, col: number): string =>
  displayText(engine.value(sheet.id, row, col), sheet.cells.get(cellKey(row, col))?.style?.numberFormat);

/** Reorders whole rows of a range. A formula's references move with its row, as in a copy. */
export const sortCells = (engine: Engine, sheetId: string, range: CellRange, keys: readonly SortKey[]): CellChange[] => {
  const sheet = findSheet(engine.workbook, sheetId);
  const rows = Array.from({ length: range.r2 - range.r1 + 1 }, (_, i) => range.r1 + i);
  const sorted = [...rows].sort((a, b) => {
    for (const { col, ascending } of keys) {
      const order = sortCompare(engine.value(sheetId, a, col), engine.value(sheetId, b, col), ascending);
      if (order) return order;
    }
    return a - b;
  });
  const changes: CellChange[] = [];
  sorted.forEach((from, i) => {
    const row = range.r1 + i;
    if (from === row) return;
    for (let col = range.c1; col <= range.c2; col += 1) {
      const cell = sheet.cells.get(cellKey(from, col)) ?? null;
      if (!cell && !sheet.cells.has(cellKey(row, col))) continue;
      changes.push({ row, col, cell: cell?.f === undefined ? cell : { ...cell, f: shiftFormula(cell.f, row - from, 0) } });
    }
  });
  return changes;
};

/** Whether the first row looks like headings: all text, above something that is not. */
export const hasHeadings = (engine: Engine, sheetId: string, range: CellRange): boolean => {
  if (range.r1 === range.r2) return false;
  let other = false;
  for (let col = range.c1; col <= range.c2; col += 1) {
    const top = engine.value(sheetId, range.r1, col);
    if (top !== null && typeof top !== 'string') return false;
    const below = engine.value(sheetId, range.r1 + 1, col);
    if (top !== null && below !== null && typeof below !== 'string') other = true;
  }
  return other;
};

/** The rows a filter hides. */
export const filteredRows = (engine: Engine, sheetId: string, { range, columns }: Filter): Set<number> => {
  const sheet = findSheet(engine.workbook, sheetId);
  const hidden = new Set<number>();
  for (const { col, hidden: values, condition } of columns) {
    const unwanted = new Set(values);
    for (let row = range.r1 + 1; row <= range.r2; row += 1) {
      const shown = shownAt(engine, sheet, row, col);
      if (unwanted.has(shown) || (condition && !meets(condition, engine.value(sheetId, row, col), shown))) hidden.add(row);
    }
  }
  return hidden;
};

/** The different values of a filter column that its other columns leave visible, in order. */
export const filterChoices = (engine: Engine, sheetId: string, filter: Filter, col: number): { shown: string; count: number }[] => {
  const sheet = findSheet(engine.workbook, sheetId);
  const others = filteredRows(engine, sheetId, { ...filter, columns: filter.columns.filter((column) => column.col !== col) });
  const found = new Map<string, { count: number; row: number }>();
  for (let row = filter.range.r1 + 1; row <= filter.range.r2; row += 1) {
    if (others.has(row)) continue;
    const shown = shownAt(engine, sheet, row, col);
    const entry = found.get(shown);
    if (entry) entry.count += 1;
    else found.set(shown, { count: 1, row });
  }
  return [...found]
    .sort((a, b) => sortCompare(engine.value(sheetId, a[1].row, col), engine.value(sheetId, b[1].row, col), true))
    .map(([shown, { count }]) => ({ shown, count }));
};

/** Removes repeated rows and closes the gaps. `cols` are the ones compared. */
export const removeDuplicates = (engine: Engine, sheetId: string, range: CellRange, cols: readonly number[], headings: boolean): { changes: CellChange[]; removed: number } => {
  const sheet = findSheet(engine.workbook, sheetId);
  const seen = new Set<string>();
  const changes: CellChange[] = [];
  let to = range.r1 + (headings ? 1 : 0);
  let removed = 0;
  for (let row = to; row <= range.r2; row += 1) {
    const values = cols.map((col) => engine.value(sheetId, row, col));
    const key = values.map((value) => identityKey(typeof value === 'string' ? value.toLowerCase() : value)).join('\u0000');
    // Empty rows below the data are not repeats of each other.
    if (values.some((value) => value !== null)) {
      if (seen.has(key)) {
        removed += 1;
        continue;
      }
      seen.add(key);
    }
    if (to !== row) {
      for (let col = range.c1; col <= range.c2; col += 1) {
        const cell = sheet.cells.get(cellKey(row, col)) ?? null;
        changes.push({ row: to, col, cell: cell?.f === undefined ? cell : { ...cell, f: shiftFormula(cell.f, to - row, 0) } });
      }
    }
    to += 1;
  }
  if (removed) for (let row = to; row <= range.r2; row += 1) for (let col = range.c1; col <= range.c2; col += 1) changes.push({ row, col, cell: null });
  return { changes, removed };
};

/** The cells inside `ranges` that hold something, in reading order. */
const contentIn = (sheet: Sheet, ranges: readonly CellRange[]): { row: number; col: number; cell: Cell }[] => {
  const out: { row: number; col: number; cell: Cell }[] = [];
  const width = cellKey(1, 0);
  for (const [key, cell] of sheet.cells) {
    const row = Math.floor(key / width);
    const col = key - row * width;
    if (hasContent(cell) && ranges.some((range) => contains(range, row, col))) out.push({ row, col, cell });
  }
  return out.sort((a, b) => a.row - b.row || a.col - b.col);
};

export const trimSpaces = (sheet: Sheet, ranges: readonly CellRange[]): CellChange[] =>
  contentIn(sheet, ranges).flatMap(({ row, col, cell }) => {
    if (typeof cell.v !== 'string') return [];
    const v = cell.v.replace(/[\s\u00a0]+/g, ' ').trim();
    return v === cell.v ? [] : [{ row, col, cell: cellFromInput(v, cell) }];
  });

const SEPARATORS = [',', ';', '\t', '.', ' '];

/** The character that splits the most cells, trying the likely ones first. */
export const guessSeparator = (texts: readonly string[]): string => {
  let best = ',';
  let most = 0;
  for (const separator of SEPARATORS) {
    const count = texts.filter((text) => text.includes(separator)).length;
    if (count > most) [best, most] = [separator, count];
  }
  return best;
};

export const splitCells = (sheet: Sheet, range: CellRange, separator: string | null): CellChange[] => {
  const cells = contentIn(sheet, [{ ...range, c2: range.c1 }]).filter(({ cell }) => cell.f === undefined);
  const texts = cells.map(({ cell }) => String(cell.v));
  const by = separator ?? guessSeparator(texts);
  return cells.flatMap(({ row, col, cell }, i) => {
    const parts = texts[i].split(by).map((part) => part.trim()).filter((part, _, all) => by !== ' ' || part !== '' || all.length === 1);
    if (parts.length < 2) return [];
    return parts.map((part, j) => ({ row, col: col + j, cell: cellFromInput(part, j ? sheet.cells.get(cellKey(row, col + j)) : { style: cell.style }) }));
  });
};

export interface FindOptions {
  text: string;
  matchCase: boolean;
  /** The whole cell must match. */
  entire: boolean;
  regex: boolean;
  /** Look at formulas, not at what they show. */
  formulas: boolean;
}

export type Match = CellPos & { sheetId: string };

/** The pattern to look for, or null when a regular expression is not valid. */
export const findPattern = ({ text, matchCase, entire, regex }: FindOptions): RegExp | null => {
  const source = regex ? text : text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  try {
    return new RegExp(entire ? `^(?:${source})$` : source, matchCase ? 'gu' : 'giu');
  } catch {
    return null;
  }
};

export const findCells = (engine: Engine, sheetIds: readonly string[], range: CellRange | null, options: FindOptions): Match[] => {
  const pattern = options.text ? findPattern(options) : null;
  if (!pattern) return [];
  return sheetIds.flatMap((sheetId) => {
    const sheet = findSheet(engine.workbook, sheetId);
    const matches: Match[] = [];
    engine.eachValue(sheetId, range ?? { r1: 0, c1: 0, r2: sheet.rows - 1, c2: sheet.cols - 1 }, (_, row, col) => {
      const cell = sheet.cells.get(cellKey(row, col));
      const text = options.formulas && cell?.f !== undefined ? cell.f : shownAt(engine, sheet, row, col);
      pattern.lastIndex = 0;
      if (pattern.test(text)) matches.push({ sheetId, row, col });
    });
    return matches.sort((a, b) => a.row - b.row || a.col - b.col);
  });
};

/** Replaces inside a cell. Results of formulas cannot be edited, so those give null unless formulas are searched. */
export const replaceInCell = (cell: Cell, options: FindOptions, replacement: string): Cell | null => {
  const pattern = findPattern(options);
  if (!pattern || (cell.f !== undefined && !options.formulas)) return null;
  const by = options.regex ? replacement : replacement.replace(/\$/g, '$$$$');
  const shown = cell.f ?? displayText(cell.v ?? null, cell.style?.numberFormat);
  const text = pattern.test(shown) && cell.f === undefined && typeof cell.v === 'number' ? editText(cell) : shown;
  pattern.lastIndex = 0;
  const next = text.replace(pattern, by);
  return next === text ? null : cellFromInput(next, cell) ?? {};
};

