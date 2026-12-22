/**
 * Every change to a workbook is one of these commands. `applyCommand` makes
 * the change and returns the command that undoes it exactly.
 */
import { MAX_COLS, MAX_ROWS, cellKey, contains, keyCol, keyRow } from './address.ts';
import type { CellRange } from './address.ts';
import {
  adjustFormula,
  adjustSpan,
  deleteSheetInFormula,
  moveRefs,
  renameSheetInFormula,
} from './rewrite.ts';
import type { Axis } from './rewrite.ts';
import { copySheet, findSheet } from './workbook.ts';
import type { Cell, LineInfo, NamedRange, Sheet, Workbook } from './workbook.ts';

export interface CellChange {
  row: number;
  col: number;
  /** null empties the cell, format included. */
  cell: Cell | null;
}

export type Command =
  | { type: 'setCells'; sheetId: string; cells: CellChange[] }
  | { type: 'insertRows' | 'insertCols' | 'deleteRows' | 'deleteCols'; sheetId: string; at: number; count: number }
  | { type: 'moveCells'; sheetId: string; range: CellRange; toSheetId: string; row: number; col: number }
  | { type: 'setLines'; sheetId: string; axis: Axis; lines: { index: number; info: LineInfo | null }[] }
  | { type: 'setFrozen'; sheetId: string; axis: Axis; count: number }
  | { type: 'setSheetColor'; sheetId: string; color: string | null }
  | { type: 'addSheet'; sheet: Sheet; index: number }
  | { type: 'deleteSheet'; sheetId: string }
  | { type: 'renameSheet'; sheetId: string; name: string }
  | { type: 'reorderSheet'; sheetId: string; index: number }
  | { type: 'setNames'; names: NamedRange[] }
  | { type: 'setTitle'; title: string }
  | { type: 'batch'; commands: Command[] }
  /** Only made by undo: opens or closes a gap without touching any formula. */
  | { type: 'shift'; sheetId: string; axis: Axis; at: number; count: number };

/** A command that cannot run, with a message for the person. Nothing has been changed. */
export class CommandError extends Error {}

const sheetNameError = (workbook: Workbook, name: string, except?: string): string | null => {
  if (!name.trim()) return 'A sheet needs a name.';
  return workbook.sheets.some((sheet) => sheet.id !== except && sheet.name.toLowerCase() === name.toLowerCase())
    ? `There is already a sheet named "${name}".`
    : null;
};

/** Rewrites every formula, returning the commands that put the old ones back. */
const rewriteFormulas = (workbook: Workbook, rewrite: (formula: string, sheet: Sheet) => string): Command[] =>
  workbook.sheets.flatMap((sheet): Command[] => {
    const old: CellChange[] = [];
    for (const [key, cell] of sheet.cells) {
      if (cell.f === undefined) continue;
      const f = rewrite(cell.f, sheet);
      if (f === cell.f) continue;
      old.push({ row: keyRow(key), col: keyCol(key), cell });
      sheet.cells.set(key, { ...cell, f });
    }
    return old.length ? [{ type: 'setCells', sheetId: sheet.id, cells: old }] : [];
  });

const setNames = (workbook: Workbook, names: NamedRange[]): Command[] => {
  const old = workbook.names;
  if (names.length === old.length && names.every((name, i) => name === old[i])) return [];
  workbook.names = names;
  return [{ type: 'setNames', names: old }];
};

const lineInfo = (sheet: Sheet, axis: Axis): Map<number, LineInfo> => (axis === 'row' ? sheet.rowInfo : sheet.colInfo);

/** Opens a gap (count > 0) or removes lines (count < 0); returns the commands that put back what was removed. */
const shiftCells = (sheet: Sheet, axis: Axis, at: number, count: number): Command[] => {
  const removed: CellChange[] = [];
  const removedLines: { index: number; info: LineInfo }[] = [];
  const lines = new Map<number, LineInfo>();
  for (const [index, info] of lineInfo(sheet, axis)) {
    if (index < at) lines.set(index, info);
    else if (count < 0 && index < at - count) removedLines.push({ index, info });
    else lines.set(index + count, info);
  }
  const next = new Map<number, Cell>();
  for (const [key, cell] of sheet.cells) {
    const row = keyRow(key);
    const col = keyCol(key);
    const position = axis === 'row' ? row : col;
    if (position < at) next.set(key, cell);
    else if (count < 0 && position < at - count) removed.push({ row, col, cell });
    else next.set(axis === 'row' ? cellKey(row + count, col) : cellKey(row, col + count), cell);
  }
  sheet.cells = next;
  if (axis === 'row') {
    sheet.rows += count;
    sheet.rowInfo = lines;
  } else {
    sheet.cols += count;
    sheet.colInfo = lines;
  }
  return [
    ...(removed.length ? [{ type: 'setCells', sheetId: sheet.id, cells: removed } as const] : []),
    ...(removedLines.length ? [{ type: 'setLines', sheetId: sheet.id, axis, lines: removedLines } as const] : []),
  ];
};

const changeLines = (workbook: Workbook, sheet: Sheet, axis: Axis, at: number, count: number): Command => {
  const size = axis === 'row' ? sheet.rows : sheet.cols;
  const limit = axis === 'row' ? MAX_ROWS : MAX_COLS;
  const lines = axis === 'row' ? 'rows' : 'columns';
  if (count === 0 || at < 0 || at > size || (count < 0 && at - count > size)) throw new CommandError(`Those ${lines} do not exist.`);
  if (count < 0 && size + count < 1) throw new CommandError(`You cannot delete all the ${lines}.`);
  if (size + count > limit) throw new CommandError(`A sheet can have at most ${limit.toLocaleString('en-US')} ${lines}.`);

  const removed = shiftCells(sheet, axis, at, count);
  // The old formulas sit at their new positions here; undo moves the cells
  // back first, so record them at the positions they will return to.
  const restore = rewriteFormulas(workbook, (formula, home) => adjustFormula(formula, home.name, sheet.name, axis, at, count))
    .map((command) => {
      if (command.type !== 'setCells' || command.sheetId !== sheet.id) return command;
      const cells = command.cells.map((change) => {
        const position = change[axis];
        const original = position >= at + Math.max(count, 0) ? position - count : position;
        return { ...change, [axis]: original };
      });
      return { ...command, cells };
    });
  const names = setNames(workbook, workbook.names.map((named) => {
    if (named.sheetId !== sheet.id || !named.range) return named;
    const [lo, hi] = axis === 'row' ? (['r1', 'r2'] as const) : (['c1', 'c2'] as const);
    const span = adjustSpan(named.range[lo], named.range[hi], at, count);
    if (span && span[0] === named.range[lo] && span[1] === named.range[hi]) return named;
    return { ...named, range: span ? { ...named.range, [lo]: span[0], [hi]: span[1] } : null };
  }));
  const frozenKey = axis === 'row' ? 'frozenRows' : 'frozenCols';
  const frozen = sheet[frozenKey];
  if (at < frozen) sheet[frozenKey] = Math.max(at, frozen + count);
  return {
    type: 'batch',
    commands: [
      { type: 'shift', sheetId: sheet.id, axis, at, count: -count },
      ...removed,
      ...(sheet[frozenKey] === frozen ? [] : [{ type: 'setFrozen', sheetId: sheet.id, axis, count: frozen } as const]),
      ...restore,
      ...names,
    ],
  };
};

const moveCells = (workbook: Workbook, command: Extract<Command, { type: 'moveCells' }>): Command => {
  const from = findSheet(workbook, command.sheetId);
  const to = findSheet(workbook, command.toSheetId);
  const { range } = command;
  const dRow = command.row - range.r1;
  const dCol = command.col - range.c1;
  if (command.row < 0 || command.col < 0 || range.r2 + dRow >= to.rows || range.c2 + dCol >= to.cols) {
    throw new CommandError('There is not enough room to move the cells there.');
  }
  const target: CellRange = { r1: command.row, c1: command.col, r2: range.r2 + dRow, c2: range.c2 + dCol };
  const before = { from: from.cells, to: to.cells };
  const move = { fromSheet: from.name, range, toSheet: to.name, dRow, dCol };

  const moving: [number, Cell][] = [];
  const fromCells = new Map(from.cells);
  for (const [key, cell] of from.cells) {
    if (!contains(range, keyRow(key), keyCol(key))) continue;
    fromCells.delete(key);
    const f = cell.f === undefined ? undefined : moveRefs(cell.f, from.name, to.name, move);
    moving.push([cellKey(keyRow(key) + dRow, keyCol(key) + dCol), f === cell.f ? cell : { ...cell, f }]);
  }
  from.cells = fromCells;
  const toCells = from === to ? fromCells : new Map(to.cells);
  for (const key of [...toCells.keys()]) if (contains(target, keyRow(key), keyCol(key))) toCells.delete(key);
  to.cells = toCells;
  rewriteFormulas(workbook, (formula, home) => moveRefs(formula, home.name, home.name, move));
  for (const [key, cell] of moving) toCells.set(key, cell);

  // Compare with the maps from before the move to find what to put back.
  const difference = (old: Map<number, Cell>, sheet: Sheet): Command => {
    const cells: CellChange[] = [];
    for (const key of new Set([...old.keys(), ...sheet.cells.keys()])) {
      const cell = old.get(key);
      if (cell !== sheet.cells.get(key)) cells.push({ row: keyRow(key), col: keyCol(key), cell: cell ?? null });
    }
    return { type: 'setCells', sheetId: sheet.id, cells };
  };
  const undo = [difference(before.from, from), ...(from === to ? [] : [difference(before.to, to)])];
  return { type: 'batch', commands: undo };
};

/** `moveCells` also edits formulas on other sheets; this records those. */
const withOtherSheets = (workbook: Workbook, skip: readonly string[], change: () => Command): Command => {
  const others = workbook.sheets.filter((sheet) => !skip.includes(sheet.id)).map((sheet) => [sheet, new Map(sheet.cells)] as const);
  const undo = change();
  const commands = others.flatMap(([sheet, old]): Command[] => {
    const cells: CellChange[] = [];
    for (const [key, cell] of old) if (sheet.cells.get(key) !== cell) cells.push({ row: keyRow(key), col: keyCol(key), cell });
    return cells.length ? [{ type: 'setCells', sheetId: sheet.id, cells }] : [];
  });
  return { type: 'batch', commands: [undo, ...commands] };
};

export const applyCommand = (workbook: Workbook, command: Command): Command => {
  switch (command.type) {
    case 'setCells': {
      const sheet = findSheet(workbook, command.sheetId);
      if (command.cells.some(({ row, col }) => row < 0 || col < 0 || row >= sheet.rows || col >= sheet.cols)) {
        throw new CommandError('That is beyond the edge of the sheet.');
      }
      const old = command.cells.map(({ row, col, cell }): CellChange => {
        const key = cellKey(row, col);
        const previous = sheet.cells.get(key) ?? null;
        if (cell) sheet.cells.set(key, cell);
        else sheet.cells.delete(key);
        return { row, col, cell: previous };
      });
      return { type: 'setCells', sheetId: sheet.id, cells: old.reverse() };
    }
    case 'insertRows':
    case 'insertCols':
      return changeLines(workbook, findSheet(workbook, command.sheetId), command.type === 'insertRows' ? 'row' : 'col', command.at, command.count);
    case 'deleteRows':
    case 'deleteCols':
      return changeLines(workbook, findSheet(workbook, command.sheetId), command.type === 'deleteRows' ? 'row' : 'col', command.at, -command.count);
    case 'shift': {
      const sheet = findSheet(workbook, command.sheetId);
      const removed = shiftCells(sheet, command.axis, command.at, command.count);
      const undo: Command = { ...command, count: -command.count };
      return removed.length ? { type: 'batch', commands: [undo, ...removed] } : undo;
    }
    case 'setLines': {
      const sheet = findSheet(workbook, command.sheetId);
      const all = lineInfo(sheet, command.axis);
      const old = command.lines.map(({ index, info }) => {
        const previous = all.get(index) ?? null;
        if (info) all.set(index, info);
        else all.delete(index);
        return { index, info: previous };
      });
      return { ...command, lines: old.reverse() };
    }
    case 'setFrozen': {
      const sheet = findSheet(workbook, command.sheetId);
      const key = command.axis === 'row' ? 'frozenRows' : 'frozenCols';
      const count = sheet[key];
      sheet[key] = command.count;
      return { ...command, count };
    }
    case 'setSheetColor': {
      const sheet = findSheet(workbook, command.sheetId);
      const { color } = sheet;
      sheet.color = command.color;
      return { ...command, color };
    }
    case 'moveCells':
      return withOtherSheets(workbook, [command.sheetId, command.toSheetId], () => moveCells(workbook, command));
    case 'addSheet': {
      const problem = sheetNameError(workbook, command.sheet.name);
      if (problem) throw new CommandError(problem);
      // Copied, so that later edits never reach the sheet stored in the undo history.
      workbook.sheets.splice(command.index, 0, copySheet(command.sheet));
      return { type: 'deleteSheet', sheetId: command.sheet.id };
    }
    case 'deleteSheet': {
      const sheet = findSheet(workbook, command.sheetId);
      if (workbook.sheets.length === 1) throw new CommandError('You cannot delete the only sheet.');
      const index = workbook.sheets.indexOf(sheet);
      workbook.sheets.splice(index, 1);
      const formulas = rewriteFormulas(workbook, (formula) => deleteSheetInFormula(formula, sheet.name));
      const names = setNames(workbook, workbook.names.map((named) => (named.sheetId === sheet.id && named.range ? { ...named, range: null } : named)));
      return { type: 'batch', commands: [{ type: 'addSheet', sheet, index }, ...formulas, ...names] };
    }
    case 'renameSheet': {
      const sheet = findSheet(workbook, command.sheetId);
      const problem = sheetNameError(workbook, command.name, sheet.id);
      if (problem) throw new CommandError(problem);
      const old = sheet.name;
      sheet.name = command.name;
      const formulas = rewriteFormulas(workbook, (formula) => renameSheetInFormula(formula, old, command.name));
      return { type: 'batch', commands: [{ type: 'renameSheet', sheetId: sheet.id, name: old }, ...formulas] };
    }
    case 'reorderSheet': {
      const sheet = findSheet(workbook, command.sheetId);
      const old = workbook.sheets.indexOf(sheet);
      workbook.sheets.splice(old, 1);
      workbook.sheets.splice(command.index, 0, sheet);
      return { ...command, index: old };
    }
    case 'setNames': {
      const names = workbook.names;
      workbook.names = command.names;
      return { type: 'setNames', names };
    }
    case 'setTitle': {
      const { title } = workbook;
      workbook.title = command.title;
      return { type: 'setTitle', title };
    }
    case 'batch': {
      const undo: Command[] = [];
      try {
        for (const part of command.commands) undo.unshift(applyCommand(workbook, part));
      } catch (error) {
        for (const part of undo) applyCommand(workbook, part);
        throw error;
      }
      return { type: 'batch', commands: undo };
    }
  }
};
