/** What the Data menu does: filters, sorting, input rules, cleaning, find and replace, quick sums. */
import { cellKey, contains, intersects, rangeName } from './address.ts';
import type { CellRange } from './address.ts';
import type { CellChange, Command } from './commands.ts';
import { filteredRows, findCells, hasHeadings, removeDuplicates, replaceInCell, sortCells, splitCells, trimSpaces } from './dataTools.ts';
import type { FindOptions, Match, SortKey } from './dataTools.ts';
import { FormulaSyntaxError, parseFormula } from './parser.ts';
import { refRange } from './rewrite.ts';
import { isFullCols, isFullRows, lastRange, selectCell, selectRange } from './selection.ts';
import type { Session } from './session.ts';
import { hasContent } from './workbook.ts';
import type { Cell, Filter, FilterColumn, InputRule } from './workbook.ts';

/** The selected cells, or the block of data around a single one. Whole columns stop where the data does. */
export const dataRange = (session: Session): CellRange => {
  const { sheet, selection } = session;
  if (!session.hasMany) return session.dataBlock(selection.active);
  const range = lastRange(selection);
  const used = session.engine.usedSize(sheet.id);
  return {
    ...range,
    r2: isFullCols(sheet, range) ? Math.max(range.r1, used.rows - 1) : range.r2,
    c2: isFullRows(sheet, range) ? Math.max(range.c1, used.cols - 1) : range.c2,
  };
};

// --- Filters ---------------------------------------------------------------------------

/** Sets the filter and hides or shows the rows it changes. */
const setFilter = (session: Session, name: string, filter: Filter | null): void => {
  const { sheet, engine } = session;
  const hidden = filter ? filteredRows(engine, sheet.id, filter) : new Set<number>();
  const lines: Extract<Command, { type: 'setLines' }>['lines'] = [];
  for (const [index, { filtered, ...info }] of sheet.rowInfo) if (filtered && !hidden.has(index)) lines.push({ index, info: Object.keys(info).length ? info : null });
  for (const index of hidden) if (!sheet.rowInfo.get(index)?.filtered) lines.push({ index, info: { ...sheet.rowInfo.get(index), filtered: true } });
  session.run(name, {
    type: 'batch',
    commands: [
      { type: 'setFeatures', sheetId: sheet.id, features: { filter } },
      ...(lines.length ? [{ type: 'setLines', sheetId: sheet.id, axis: 'row', lines } as const] : []),
    ],
  }, session.selection);
};

export const toggleFilter = (session: Session): void => {
  if (session.sheet.filter) {
    setFilter(session, 'remove filter', null);
    return;
  }
  const range = dataRange(session);
  if (range.r1 === range.r2) session.say('Select a table with headings, then add the filter.');
  else setFilter(session, 'create filter', { range, columns: [] });
};

export const setFilterColumn = (session: Session, col: number, column: Omit<FilterColumn, 'col'> | null): void => {
  const { filter } = session.sheet;
  if (!filter) return;
  const columns = filter.columns.filter((other) => other.col !== col);
  setFilter(session, 'filter', { ...filter, columns: column ? [...columns, { col, ...column }] : columns });
};

// --- Sorting -----------------------------------------------------------------------------

export const sortBy = (session: Session, range: CellRange, keys: readonly SortKey[], headings: boolean): void => {
  const { sheet, engine } = session;
  const body = headings ? { ...range, r1: range.r1 + 1 } : range;
  if (body.r1 > body.r2) return;
  if (sheet.merges.some((merge) => intersects(merge, body))) {
    session.say('Unmerge the cells first: a table with merged cells cannot be sorted.');
    return;
  }
  session.transact('sort', () => {
    const cells = sortCells(engine, sheet.id, body, keys);
    if (cells.length) session.run('sort', { type: 'setCells', sheetId: sheet.id, cells }, session.selection);
    if (sheet.filter?.columns.length && intersects(sheet.filter.range, body)) setFilter(session, 'filter', sheet.filter);
  });
};

/** Sorts the selected cells, or the table around the active cell, by the active column. */
export const quickSort = (session: Session, ascending: boolean): void => {
  const range = dataRange(session);
  sortBy(session, range, [{ col: session.selection.active.col, ascending }], hasHeadings(session.engine, session.activeSheetId, range));
};

// --- Input rules ---------------------------------------------------------------------------

export const setRule = (session: Session, range: CellRange, rule: InputRule | null): void => {
  const { sheet } = session;
  const cells: CellChange[] = [];
  for (let row = range.r1; row <= range.r2; row += 1) {
    for (let col = range.c1; col <= range.c2; col += 1) {
      const old = sheet.cells.get(cellKey(row, col));
      const { rule: was, ...rest } = old ?? ({} as Cell);
      if (!was && !rule) continue;
      const next: Cell = { ...rest, ...(rule ? { rule } : {}) };
      if (rule?.type === 'checkbox' && next.f === undefined && typeof next.v !== 'boolean') next.v = false;
      if (was?.type === 'checkbox' && rule?.type !== 'checkbox' && next.v === false) delete next.v;
      cells.push({ row, col, cell: Object.keys(next).length ? next : null });
    }
  }
  if (cells.length) session.run(rule ? 'input rule' : 'remove input rule', { type: 'setCells', sheetId: sheet.id, cells }, session.selection);
};

export const insertCheckboxes = (session: Session): void => {
  const range = dataLimited(session);
  setRule(session, range, { type: 'checkbox', strict: true });
};

/** The selection, with whole columns cut to 1,000 rows. */
export const dataLimited = (session: Session): CellRange => {
  const range = lastRange(session.selection);
  return { ...range, r2: Math.min(range.r2, range.r1 + 999) };
};

/** Space or a click: ticks every checkbox in the selection, or clears them if the active one is ticked. */
export const toggleCheckboxes = (session: Session): boolean => {
  const { sheet, selection } = session;
  const { row, col } = selection.active;
  const first = sheet.cells.get(cellKey(row, col));
  if (first?.rule?.type !== 'checkbox' || first.f !== undefined) return false;
  const v = first.v !== true;
  const cells: CellChange[] = [];
  for (const [key, cell] of sheet.cells) {
    const at = { row: Math.floor(key / cellKey(1, 0)), col: key % cellKey(1, 0) };
    if (cell.rule?.type === 'checkbox' && cell.f === undefined && cell.v !== v && selection.ranges.some((range) => contains(range, at.row, at.col))) cells.push({ ...at, cell: { ...cell, v } });
  }
  session.run('checkbox', { type: 'setCells', sheetId: sheet.id, cells }, selection);
  session.emit({ type: 'edit', sheetId: sheet.id, row, col, text: v ? 'TRUE' : 'FALSE' });
  return true;
};

// --- Cleaning --------------------------------------------------------------------------------

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const dropDuplicates = (session: Session, range: CellRange, cols: readonly number[], headings: boolean): void => {
  if (session.sheet.merges.some((merge) => intersects(merge, range))) {
    session.say('Unmerge the cells first.');
    return;
  }
  const { changes, removed } = removeDuplicates(session.engine, session.activeSheetId, range, cols, headings);
  if (removed) session.run('remove duplicates', { type: 'setCells', sheetId: session.activeSheetId, cells: changes }, selectRange(range));
  session.say(removed ? `${count(removed, 'repeated row')} removed.` : 'There are no repeated rows.');
};

export const trimSelection = (session: Session): void => {
  const cells = trimSpaces(session.sheet, session.hasMany ? session.selection.ranges : [dataRange(session)]);
  if (cells.length) session.run('trim', { type: 'setCells', sheetId: session.activeSheetId, cells }, session.selection);
  session.say(cells.length ? `Extra spaces removed from ${count(cells.length, 'cell')}.` : 'There are no extra spaces.');
};

export const splitSelection = (session: Session, separator: string | null): void => {
  const { sheet } = session;
  const range = lastRange(session.selection);
  const cells = splitCells(sheet, { ...range, r2: isFullCols(sheet, range) ? session.engine.usedSize(sheet.id).rows - 1 : range.r2 }, separator);
  const width = Math.max(0, ...cells.map((cell) => cell.col + 1));
  if (!cells.length) {
    session.say('Nothing to split: that separator is not in the selected cells.');
    return;
  }
  session.run('split text', {
    type: 'batch',
    commands: [
      ...(width > sheet.cols ? [{ type: 'insertCols', sheetId: sheet.id, at: sheet.cols, count: width - sheet.cols } as const] : []),
      { type: 'setCells', sheetId: sheet.id, cells },
    ],
  }, session.selection);
};

// --- Find and replace ---------------------------------------------------------------------------

export const findAll = (session: Session, options: FindOptions, everywhere: boolean, range: CellRange | null): Match[] =>
  findCells(session.engine, everywhere ? session.workbook.sheets.map((sheet) => sheet.id) : [session.activeSheetId], everywhere ? null : range, options);

export const goToMatch = (session: Session, match: Match): void => {
  session.showSheet(match.sheetId);
  session.select(selectCell(match));
};

/** Returns how many cells changed. */
export const replaceMatches = (session: Session, matches: readonly Match[], options: FindOptions, replacement: string): number => {
  const bySheet = new Map<string, CellChange[]>();
  for (const { sheetId, row, col } of matches) {
    const cell = session.workbook.sheets.find((sheet) => sheet.id === sheetId)?.cells.get(cellKey(row, col));
    const next = cell && replaceInCell(cell, options, replacement);
    if (!next) continue;
    if (!bySheet.has(sheetId)) bySheet.set(sheetId, []);
    bySheet.get(sheetId)!.push({ row, col, cell: Object.keys(next).length ? next : null });
  }
  if (!bySheet.size) return 0;
  const done = session.run('replace', { type: 'batch', commands: [...bySheet].map(([sheetId, cells]) => ({ type: 'setCells', sheetId, cells })) }, session.selection);
  return done ? [...bySheet.values()].reduce((sum, cells) => sum + cells.length, 0) : 0;
};

// --- Quick sums -----------------------------------------------------------------------------------

/**
 * Alt+= and the Σ button. With several cells selected, results go under each
 * column. With one, a formula is started for the numbers above it or to its left.
 */
export const quickFunction = (session: Session, name: string): void => {
  const { sheet, selection, engine } = session;
  const isNumber = (row: number, col: number): boolean => typeof engine.value(sheet.id, row, col) === 'number';
  if (session.hasMany) {
    const range = dataRange(session);
    const row = range.r2 + 1;
    const cells: CellChange[] = [];
    if (row < sheet.rows) {
      for (let col = range.c1; col <= range.c2; col += 1) {
        const old = sheet.cells.get(cellKey(row, col));
        if (!hasContent(old)) cells.push({ row, col, cell: { ...(old as Cell | undefined), f: `=${name}(${rangeName({ ...range, c1: col, c2: col })})` } });
      }
    }
    if (cells.length === range.c2 - range.c1 + 1) {
      session.run(name, { type: 'setCells', sheetId: sheet.id, cells }, selectRange({ ...range, r1: row, r2: row }));
      return;
    }
    session.say('There is something in the way below the selected cells.');
    return;
  }
  const { row, col } = selection.active;
  let r1 = row;
  while (r1 > 0 && isNumber(r1 - 1, col)) r1 -= 1;
  let c1 = col;
  while (c1 > 0 && isNumber(row, c1 - 1)) c1 -= 1;
  const range = r1 < row ? { r1, c1: col, r2: row - 1, c2: col } : c1 < col ? { r1: row, c1, r2: row, c2: col - 1 } : null;
  const text = `=${name}(${range ? rangeName(range) : ''}`;
  session.beginEdit(text);
};

/** "A1:B5, D1:D5" on the active sheet; null when any part is not a range. Whole columns and rows end at the edge of the sheet. */
export const rangesFromText = (session: Session, text: string): CellRange[] | null => {
  const { sheet } = session;
  const ranges = text.split(',').map((part): CellRange | null => {
    try {
      const { ast } = parseFormula(`=${part.trim()}`);
      if (ast.type !== 'ref' || (ast.sheet !== undefined && ast.sheet.toLowerCase() !== sheet.name.toLowerCase())) return null;
      const range = refRange(ast);
      return range.r1 < sheet.rows && range.c1 < sheet.cols ? { ...range, r2: Math.min(range.r2, sheet.rows - 1), c2: Math.min(range.c2, sheet.cols - 1) } : null;
    } catch (error) {
      if (error instanceof FormulaSyntaxError) return null;
      throw error;
    }
  });
  return ranges.every((range) => range !== null) ? ranges : null;
};
