/**
 * Every change to a workbook is one of these commands. `applyCommand` makes
 * the change and returns the command that undoes it exactly.
 */
import { MAX_COLS, MAX_ROWS, cellKey, contains, keyCol, keyRow } from './address.ts';
import type { CellRange } from './address.ts';
import type { Chart, ErrorBars } from './chartTypes.ts';
import {
  adjustFormula,
  adjustSpan,
  deleteSheetInFormula,
  moveRefs,
  renameSheetInFormula,
} from './rewrite.ts';
import type { Axis } from './rewrite.ts';
import { copySheet, findSheet } from './workbook.ts';
import type { Cell, LineInfo, NamedRange, Sheet, SheetFeatures, Workbook } from './workbook.ts';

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
  | { type: 'setFeatures'; sheetId: string; features: Partial<SheetFeatures> }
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

const setFeatures = (sheet: Sheet, features: Partial<SheetFeatures>): Command[] => {
  const old: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(features)) {
    const key = name as keyof SheetFeatures;
    if (sheet[key] !== value) old[key] = sheet[key];
  }
  if (!Object.keys(old).length) return [];
  Object.assign(sheet, features);
  return [{ type: 'setFeatures', sheetId: sheet.id, features: old as Partial<SheetFeatures> }];
};

/**
 * Moves everything tied to a range. `change` gives the new range, null when it
 * is gone, or the same object when it stays.
 */
const mapFeatures = (sheet: Sheet, change: (range: CellRange) => CellRange | null): Command[] => {
  const each = <T extends { range: CellRange }>(items: readonly T[]): readonly T[] => {
    const next = items.flatMap((item) => {
      const range = change(item.range);
      return range === item.range ? [item] : range ? [{ ...item, range }] : [];
    });
    return next.length === items.length && next.every((item, i) => item === items[i]) ? items : next;
  };
  const merges = each(sheet.merges.map((range) => ({ range }))).map(({ range }) => range).filter((r) => r.r1 !== r.r2 || r.c1 !== r.c2);
  const formats = sheet.formats.flatMap((format) => {
    const ranges = format.ranges.map(change);
    if (ranges.every((range, i) => range === format.ranges[i])) return [format];
    const left = ranges.filter((range) => range !== null);
    return left.length ? [{ ...format, ranges: left }] : [];
  });
  const same = <T>(a: readonly T[], b: readonly T[]): readonly T[] => (a.length === b.length && a.every((item, i) => item === b[i]) ? b : a);
  let { filter } = sheet;
  if (filter) {
    const range = change(filter.range);
    if (range !== filter.range) {
      const { r1 } = filter.range;
      filter = range && {
        range,
        columns: filter.columns.flatMap((column) => {
          const moved = change({ r1, c1: column.col, r2: r1, c2: column.col });
          return moved ? [{ ...column, col: moved.c1 }] : [];
        }),
      };
    }
  }
  return setFeatures(sheet, {
    merges: same(merges, sheet.merges), formats: same(formats, sheet.formats), banding: each(sheet.banding), locks: each(sheet.locks), filter,
  });
};

/** A chart with every reference changed; the same object when none is. */
const rewriteChart = (chart: Chart, rewrite: (formula: string) => string): Chart => {
  let changed = false;
  const next = (formula: string): string => {
    const out = rewrite(formula);
    changed ||= out !== formula;
    return out;
  };
  const bars = (error: ErrorBars): ErrorBars => (error.type === 'cells' ? { ...error, source: next(error.source) } : error);
  const out: Chart = {
    ...chart,
    labels: chart.labels === null ? null : next(chart.labels),
    series: chart.series.map((series) => ({
      ...series,
      values: next(series.values),
      ...(series.xError ? { xError: bars(series.xError) } : {}),
      ...(series.yError ? { yError: bars(series.yError) } : {}),
    })),
  };
  return changed ? out : chart;
};

/** Formulas kept outside cells: in conditional formats and charts. */
const rewriteFeatures = (sheet: Sheet, rewrite: (formula: string, sheet: Sheet) => string): Command[] => {
  let changed = false;
  const formats = sheet.formats.map((format) => {
    if (format.type !== 'single') return format;
    const values = format.condition.values.map((value) => (value.startsWith('=') ? rewrite(value, sheet) : value));
    if (values.every((value, i) => value === format.condition.values[i])) return format;
    changed = true;
    return { ...format, condition: { ...format.condition, values } };
  });
  const charts = sheet.charts.map((chart) => rewriteChart(chart, (formula) => rewrite(formula, sheet)));
  return setFeatures(sheet, {
    ...(changed ? { formats } : {}),
    ...(charts.some((chart, i) => chart !== sheet.charts[i]) ? { charts } : {}),
  });
};

/** Rewrites every formula, returning the commands that put the old ones back. */
const rewriteFormulas = (workbook: Workbook, rewrite: (formula: string, sheet: Sheet) => string): Command[] =>
  workbook.sheets.flatMap((sheet): Command[] => {
    const old: CellChange[] = [];
    for (const [key, cell] of sheet.cells) {
      const source = cell.rule?.type === 'range' ? cell.rule.source : undefined;
      if (cell.f === undefined && source === undefined) continue;
      const f = cell.f === undefined ? undefined : rewrite(cell.f, sheet);
      const newSource = source === undefined ? undefined : rewrite(source, sheet);
      if (f === cell.f && source === newSource) continue;
      old.push({ row: keyRow(key), col: keyCol(key), cell });
      sheet.cells.set(key, {
        ...cell,
        ...(f === undefined ? {} : { f }),
        ...(cell.rule?.type === 'range' ? { rule: { ...cell.rule, source: newSource! } } : {}),
      });
    }
    return [
      ...(old.length ? [{ type: 'setCells', sheetId: sheet.id, cells: old } as const] : []),
      ...rewriteFeatures(sheet, rewrite),
    ];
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
  const features = mapFeatures(sheet, (range) => {
    const [lo, hi] = axis === 'row' ? (['r1', 'r2'] as const) : (['c1', 'c2'] as const);
    const span = adjustSpan(range[lo], range[hi], at, count);
    return span && span[0] === range[lo] && span[1] === range[hi] ? range : span && { ...range, [lo]: span[0], [hi]: span[1] };
  });
  // A chart stays with the cell under its corner, or with the next one when that is deleted.
  const place = axis === 'row' ? 'row' : 'col';
  const charts = sheet.charts.map((chart) => {
    const next = chart[place] < at ? chart[place] : count < 0 && chart[place] < at - count ? at : chart[place] + count;
    return next === chart[place] ? chart : { ...chart, [place]: Math.min(next, size + count - 1) };
  });
  if (charts.some((chart, i) => chart !== sheet.charts[i])) features.unshift(...setFeatures(sheet, { charts }));
  const frozenKey = axis === 'row' ? 'frozenRows' : 'frozenCols';
  const frozen = sheet[frozenKey];
  if (at < frozen) sheet[frozenKey] = Math.max(at, frozen + count);
  return {
    type: 'batch',
    commands: [
      { type: 'shift', sheetId: sheet.id, axis, at, count: -count },
      ...removed,
      ...(sheet[frozenKey] === frozen ? [] : [{ type: 'setFrozen', sheetId: sheet.id, axis, count: frozen } as const]),
      // Before `restore`, which may hold a still older set of formats.
      ...features,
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

  // Merged cells, formats and so on that lie wholly inside the moved cells go with them.
  const inside = (r: CellRange): boolean => r.r1 >= range.r1 && r.r2 <= range.r2 && r.c1 >= range.c1 && r.c2 <= range.c2;
  const shifted = (r: CellRange): CellRange => ({ r1: r.r1 + dRow, c1: r.c1 + dCol, r2: r.r2 + dRow, c2: r.c2 + dCol });
  const features = from === to
    ? mapFeatures(from, (r) => (inside(r) ? shifted(r) : r))
    : [
      ...setFeatures(to, { merges: [...to.merges, ...from.merges.filter(inside).map(shifted)] }),
      ...setFeatures(from, { merges: from.merges.filter((r) => !inside(r)) }),
    ];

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
  return { type: 'batch', commands: [...undo, ...features] };
};

/** `moveCells` also edits formulas on other sheets; this records those. */
const withOtherSheets = (workbook: Workbook, skip: readonly string[], change: () => Command): Command => {
  const others = workbook.sheets.filter((sheet) => !skip.includes(sheet.id)).map((sheet) => [sheet, new Map(sheet.cells)] as const);
  const features = workbook.sheets.map((sheet) => [sheet, sheet.formats, sheet.charts] as const);
  const undo = change();
  const commands = others.flatMap(([sheet, old]): Command[] => {
    const cells: CellChange[] = [];
    for (const [key, cell] of old) if (sheet.cells.get(key) !== cell) cells.push({ row: keyRow(key), col: keyCol(key), cell });
    return cells.length ? [{ type: 'setCells', sheetId: sheet.id, cells }] : [];
  });
  // Set last, so these return to exactly what they were.
  const oldFeatures = features.flatMap(([sheet, formats, charts]): Command[] =>
    sheet.formats === formats && sheet.charts === charts ? [] : [{ type: 'setFeatures', sheetId: sheet.id, features: { formats, charts } }]);
  return { type: 'batch', commands: [undo, ...commands, ...oldFeatures] };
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
    case 'setFeatures': {
      const sheet = findSheet(workbook, command.sheetId);
      return setFeatures(sheet, command.features)[0] ?? { ...command, features: {} };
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
