import { colName, quoteSheetName } from '../address.ts';
import { inGrid, refFromNode, toArray } from '../evaluate.ts';
import { parseFormula } from '../parser.ts';
import { array, compare, errors, fromRows, identityKey, isArray, isError, isRef, sortCompare, toBoolean, toNumber, toRows } from '../values.ts';
import type { ArrayValue, RefValue, Scalar, Value } from '../values.ts';
import { wildcard } from './helpers.ts';
import { category } from './registry.ts';
import type { Ctx } from './registry.ts';

const fn = category('Lookup');

const sameType = (a: Scalar, b: Scalar): boolean => typeof a === typeof b && !isError(a) && a !== null;

/** Position of the last entry not above `key` in ascending order (or not below it in descending order). */
const nearest = (list: readonly Scalar[], key: Scalar, descending = false): number => {
  let found = -1;
  for (let i = 0; i < list.length; i += 1) {
    if (!sameType(list[i], key)) continue;
    const order = compare(list[i], key);
    if (descending ? order < 0 : order > 0) break;
    found = i;
  }
  return found;
};

const equals = (key: Scalar, wild: boolean): ((value: Scalar) => boolean) => {
  if (wild && typeof key === 'string' && /[*?~]/.test(key)) {
    const pattern = wildcard(key);
    return (value) => typeof value === 'string' && pattern.test(value);
  }
  return (value) => sameType(value, key) && compare(value, key) === 0;
};

const describe = (key: Scalar): string => (typeof key === 'string' ? `"${key}"` : String(key ?? 'an empty cell'));
const notFound = (key: Scalar): never => {
  throw errors.na(`${describe(key)} was not found in the range.`);
};

const tableLookup = (ctx: Ctx, name: string, key: Scalar, range: Value, index: number, sorted: boolean, byRow: boolean): Scalar => {
  const table = toArray(ctx, range);
  const lines = byRow ? table.rows : table.cols;
  const line = Math.trunc(index);
  if (line < 1) throw errors.value(`The position in ${name} counts from 1.`);
  if (line > lines) throw errors.ref(`${name} asks for ${byRow ? 'row' : 'column'} ${line}, but the range has only ${lines}.`);
  const at = (l: number, i: number): Scalar => (byRow ? table.data[l * table.cols + i] : table.data[i * table.cols + l]);
  const list = Array.from({ length: byRow ? table.cols : table.rows }, (_, i) => at(0, i));
  const found = sorted ? nearest(list, key) : list.findIndex(equals(key, true));
  if (found < 0) return notFound(key);
  const value = at(line - 1, found);
  if (isError(value)) throw value;
  return value;
};
const SORTED = 'is_sorted? b FALSE for an exact match, which is usually what you want. TRUE (used if left out) finds the nearest smaller value in a sorted list';
fn('VLOOKUP', `search_key s The value to find in the first column | range a The table | index n Which column to return, counting from 1 | ${SORTED}`,
  'Finds a value in the first column of a table and returns another column from that row.', 'VLOOKUP("copper", A2:C9, 3, FALSE)',
  (ctx, key: Scalar, range: Value, index: number, sorted = true) => tableLookup(ctx, 'VLOOKUP', key, range, index, sorted, false), { emptyIsZero: true });
fn('HLOOKUP', `search_key s The value to find in the first row | range a The table | index n Which row to return, counting from 1 | ${SORTED}`,
  'Finds a value in the first row of a table and returns another row from that column.', 'HLOOKUP("mass", A1:F9, 3, FALSE)',
  (ctx, key: Scalar, range: Value, index: number, sorted = true) => tableLookup(ctx, 'HLOOKUP', key, range, index, sorted, true), { emptyIsZero: true });

const line = (ctx: Ctx, value: Value): ArrayValue => {
  const list = toArray(ctx, value);
  if (list.rows !== 1 && list.cols !== 1) throw errors.na('The range to search must be a single row or a single column.');
  return list;
};
fn('MATCH', 'search_key s The value to find | range a One row or column | search_type? n 0 for an exact match. 1 (used if left out) for the nearest smaller value in ascending data, -1 for the nearest larger in descending data',
  'The position of a value in a list, counting from 1.', 'MATCH(MAX(B2:B11), B2:B11, 0)', (ctx, key: Scalar, range: Value, type = 1) => {
    const { data } = line(ctx, range);
    const found = type === 0 ? data.findIndex(equals(key, true)) : nearest(data, key, type < 0);
    return found < 0 ? notFound(key) : found + 1;
  }, { emptyIsZero: true });

const xFind = (data: readonly Scalar[], key: Scalar, mode: number, search: number): number => {
  if (![0, 1, -1, 2].includes(mode)) throw errors.value('The match mode must be 0, 1, -1 or 2.');
  if (![1, -1, 2, -2].includes(search)) throw errors.value('The search mode must be 1, -1, 2 or -2.');
  const test = key === null ? (value: Scalar) => value === null : equals(key, mode === 2);
  const exact = search === -1 ? data.findLastIndex(test) : data.findIndex(test);
  if (exact >= 0 || mode === 0 || mode === 2) return exact;
  let best = -1;
  data.forEach((value, i) => {
    if (!sameType(value, key) || (mode === 1 ? compare(value, key) < 0 : compare(value, key) > 0)) return;
    const better = best < 0 ? -1 : compare(value, data[best]) * mode;
    if (better < 0 || (better === 0 && search === -1)) best = i;
  });
  return best;
};
const MODES = 'match_mode? n 0 exact, 1 exact or next larger, -1 exact or next smaller, 2 wildcards | search_mode? n 1 from the start, -1 from the end';
fn('XMATCH', `search_key s The value to find | lookup_range a One row or column | ${MODES}`, 'The position of a value in a list, counting from 1. Looks for an exact match unless told otherwise.', 'XMATCH("run 3", A2:A20)',
  (ctx, key: Scalar, range: Value, mode = 0, search = 1) => {
    const found = xFind(line(ctx, range).data, key, mode, search);
    return found < 0 ? notFound(key) : found + 1;
  });
fn('XLOOKUP', `search_key s The value to find | lookup_range a One row or column to search | result_range a Where to take the answer from | missing_value? A What to give when nothing matches | ${MODES}`,
  'Finds a value in one range and returns the matching entry from another.', 'XLOOKUP("copper", A2:A9, C2:C9, "not listed")',
  (ctx, key: Scalar, range: Value, resultRange: Value, missing?: Value, mode = 0, search = 1) => {
    const list = line(ctx, range);
    const results = toArray(ctx, resultRange);
    const vertical = list.cols === 1 && (list.rows > 1 || results.rows === 1);
    if (vertical ? results.rows !== list.rows : results.cols !== list.cols) throw errors.value('The search range and the result range must line up.');
    const found = xFind(list.data, key, mode, search);
    if (found < 0) return missing === undefined ? notFound(key) : missing;
    return vertical
      ? array(1, results.cols, results.data.slice(found * results.cols, (found + 1) * results.cols))
      : array(results.rows, 1, Array.from({ length: results.rows }, (_, r) => results.data[r * results.cols + found]));
  });

fn('INDEX', 'reference a A range or array | row? n Which row, counting from 1; 0 for all of them | column? n Which column, counting from 1; 0 for all of them',
  'One value from a range or array, by position. Useful for picking one number out of LINEST.', 'INDEX(LINEST(B2:B11, A2:A11, TRUE, TRUE), 2, 1)',
  (ctx, source: Value, rowArg = 0, colArg = 0) => {
    const size = isRef(source) ? { rows: source.r2 - source.r1 + 1, cols: source.c2 - source.c1 + 1 } : toArray(ctx, source);
    const row = Math.trunc(rowArg);
    const col = Math.trunc(colArg);
    if (row < 0 || col < 0 || row > size.rows || col > size.cols) {
      throw errors.ref(`INDEX asks for row ${row}, column ${col}, but there are only ${size.rows} rows and ${size.cols} columns.`);
    }
    if (isRef(source)) {
      return {
        ...source,
        r1: row ? source.r1 + row - 1 : source.r1,
        r2: row ? source.r1 + row - 1 : source.r2,
        c1: col ? source.c1 + col - 1 : source.c1,
        c2: col ? source.c1 + col - 1 : source.c2,
      };
    }
    const rows = toRows(toArray(ctx, source));
    const kept = (row ? [rows[row - 1]] : rows).map((cells) => (col ? [cells[col - 1]] : cells));
    return kept.length === 1 && kept[0].length === 1 ? kept[0][0] : fromRows(kept);
  }, { arrayArgs: true });

fn('CHOOSE', 'index n Which choice, counting from 1 | choice1 x The first choice | choice2?* x More choices', 'Picks one item from a list by its position.', 'CHOOSE(2, "red", "green", "blue")',
  (_ctx, index: number, ...choices: (() => Value)[]) => {
    const i = Math.trunc(index);
    if (i < 1 || i > choices.length) throw errors.num(`There are ${choices.length} choices, so number ${i} does not exist.`);
    return choices[i - 1]();
  });

const checkRef = (ctx: Ctx, ref: RefValue): RefValue => {
  const size = ctx.host.sheetSize(ref.sheetId);
  if (!inGrid(ref.r1, ref.c1) || ref.r2 >= size.rows || ref.c2 >= size.cols) throw errors.ref('This points at cells beyond the edge of the sheet.');
  return ref;
};
fn('OFFSET', 'cell_reference r Where to start | offset_rows n Rows to move down | offset_columns n Columns to move right | height? n Rows in the result | width? n Columns in the result',
  'A range a given distance away from another.', 'OFFSET(A1, 2, 1)', (ctx, start: RefValue, rows: number, cols: number, height?: number, width?: number) => {
    const r1 = start.r1 + Math.trunc(rows);
    const c1 = start.c1 + Math.trunc(cols);
    const h = Math.trunc(height ?? start.r2 - start.r1 + 1);
    const w = Math.trunc(width ?? start.c2 - start.c1 + 1);
    if (h < 1 || w < 1) throw errors.num('The height and width must be at least 1.');
    return checkRef(ctx, { ...start, r1, c1, r2: r1 + h - 1, c2: c1 + w - 1 });
  }, { volatile: true, dynamic: true });

const r1c1 = (ctx: Ctx, text: string): RefValue | null => {
  const corners = text.split(':').map((part) => {
    const match = /^R(?:(\d+)|\[(-?\d+)\])?C(?:(\d+)|\[(-?\d+)\])?$/i.exec(part.trim());
    return match && {
      row: match[1] ? Number(match[1]) - 1 : ctx.row + Number(match[2] ?? 0),
      col: match[3] ? Number(match[3]) - 1 : ctx.col + Number(match[4] ?? 0),
    };
  });
  const [a, b = a] = corners;
  if (!a || !b || corners.length > 2) return null;
  return checkRef(ctx, {
    kind: 'ref', sheetId: ctx.sheetId,
    r1: Math.min(a.row, b.row), c1: Math.min(a.col, b.col), r2: Math.max(a.row, b.row), c2: Math.max(a.col, b.col),
  });
};
fn('INDIRECT', 'cell_reference_as_string t A cell address written as text | is_A1_notation? b FALSE for addresses like R2C3', 'The cell whose address is given as text.', 'INDIRECT("B" & 2)',
  (ctx, text: string, a1 = true) => {
    let ref: RefValue | null = null;
    if (a1) {
      try {
        ref = refFromNode(ctx, parseFormula(`=${text}`).ast);
      } catch (error) {
        if (isError(error)) throw error;
      }
    } else ref = r1c1(ctx, text);
    if (!ref) throw errors.ref(`"${text}" is not a cell or a range.`);
    return ref;
  }, { volatile: true, dynamic: true });

const position = (names: string, one: string, pick: (ref: RefValue) => [number, number], own: (ctx: Ctx) => number): void =>
  fn(names, 'cell_reference? r A cell; the formula\'s own cell if left out', `The ${one} number of a cell.`, `${names}(B5)`, (ctx, ref?: RefValue) => {
    if (!ref) return own(ctx) + 1;
    const [from, to] = pick(ref);
    if (!ctx.array || from === to) return from + 1;
    const list = Array.from({ length: to - from + 1 }, (_, i) => from + i + 1);
    return one === 'row' ? array(list.length, 1, list) : array(1, list.length, list);
  });
position('ROW', 'row', (ref) => [ref.r1, ref.r2], (ctx) => ctx.row);
position('COLUMN', 'column', (ref) => [ref.c1, ref.c2], (ctx) => ctx.col);
const sizeOf = (value: Value): { rows: number; cols: number } =>
  isRef(value) ? { rows: value.r2 - value.r1 + 1, cols: value.c2 - value.c1 + 1 } : isArray(value) ? value : { rows: 1, cols: 1 };
fn('ROWS', 'range a A range or array', 'How many rows a range has.', 'ROWS(A2:A11)', (_ctx, range: Value) => sizeOf(range).rows);
fn('COLUMNS', 'range a A range or array', 'How many columns a range has.', 'COLUMNS(A1:D1)', (_ctx, range: Value) => sizeOf(range).cols);

fn('ADDRESS', 'row n Row number | column n Column number | absolute_relative_mode? n 1 $A$1, 2 A$1, 3 $A1, 4 A1 | use_a1_notation? b FALSE for addresses like R2C3 | sheet? t A sheet name to put in front',
  'Writes a cell address as text.', 'ADDRESS(2, 3)', (_ctx, row: number, col: number, mode = 1, a1 = true, sheet?: string) => {
    const r = Math.trunc(row);
    const c = Math.trunc(col);
    if (!inGrid(r - 1, c - 1)) throw errors.value('The row and column must be 1 or more.');
    if (mode < 1 || mode > 4) throw errors.num('The mode must be 1, 2, 3 or 4.');
    const absRow = mode === 1 || mode === 2;
    const absCol = mode === 1 || mode === 3;
    const text = a1
      ? `${absCol ? '$' : ''}${colName(c - 1)}${absRow ? '$' : ''}${r}`
      : `R${absRow ? r : `[${r}]`}C${absCol ? c : `[${c}]`}`;
    return sheet === undefined ? text : `${quoteSheetName(sheet)}!${text}`;
  });

fn('TRANSPOSE', 'array_or_range a The cells to turn', 'Swaps rows and columns.', 'TRANSPOSE(A1:B5)', (ctx, range: Value) => {
  const a = toArray(ctx, range);
  return array(a.cols, a.rows, Array.from({ length: a.data.length }, (_, i) => a.data[(i % a.rows) * a.cols + Math.floor(i / a.rows)]));
});

fn('ARRAYFORMULA', 'array_formula A A formula that works on whole ranges', 'Works out a formula for every cell of its ranges and fills in all the results.', 'ARRAYFORMULA(A2:A11^2)',
  (_ctx, value: Value) => value, { arrayArgs: true });

fn('FILTER', 'range a The cells to filter | condition1 a TRUE or FALSE for each row (or column) | condition2?* a More conditions', 'Keeps the rows that meet every condition.', 'FILTER(A2:B20, B2:B20>1.5)',
  (ctx, range: Value, ...conditions: Value[]) => {
    const source = toArray(ctx, range);
    const tests = conditions.map((condition) => toArray(ctx, condition));
    const byRow = tests.every((test) => test.cols === 1 && test.rows === source.rows);
    if (!byRow && !tests.every((test) => test.rows === 1 && test.cols === source.cols)) {
      throw errors.na('Each condition must be one row or column, the same length as the range.');
    }
    const keep = (i: number): boolean =>
      tests.every((test) => {
        const value = test.data[i];
        return !isError(value) && typeof value !== 'string' && toBoolean(value);
      });
    const rows = toRows(source);
    const kept = byRow ? rows.filter((_, r) => keep(r)) : rows.map((cells) => cells.filter((_, c) => keep(c)));
    if (!kept.length || !kept[0].length) throw errors.na('No rows meet these conditions.');
    return fromRows(kept);
  }, { arrayArgs: true });

interface SortKey {
  values: Scalar[];
  ascending: boolean;
}
const sortKeys = (ctx: Ctx, source: ArrayValue, args: unknown[]): SortKey[] => {
  const keys: SortKey[] = [];
  for (let i = 0; i < args.length; i += 2) {
    const by = toArray(ctx, args[i] as Value);
    const ascending = (args[i + 1] as boolean | undefined) ?? true;
    if (by.data.length === 1 && source.rows !== 1) {
      const col = Math.trunc(toNumber(by.data[0]));
      if (col < 1 || col > source.cols) throw errors.value(`There is no column ${col} in this range to sort by.`);
      keys.push({ values: toRows(source).map((row) => row[col - 1]), ascending });
    } else {
      if (by.cols !== 1 || by.rows !== source.rows) throw errors.value('The column to sort by must have as many rows as the range.');
      keys.push({ values: by.data, ascending });
    }
  }
  return keys.length ? keys : Array.from({ length: source.cols }, (_, c) => ({ values: toRows(source).map((row) => row[c]), ascending: true }));
};
const compareBy = (keys: readonly SortKey[], a: number, b: number): number => {
  for (const key of keys) {
    const order = sortCompare(key.values[a], key.values[b], key.ascending);
    if (order !== 0) return order;
  }
  return 0;
};
const sortedOrder = (keys: readonly SortKey[], rows: number): number[] =>
  Array.from({ length: rows }, (_, i) => i).sort((a, b) => compareBy(keys, a, b) || a - b);

fn('SORT', 'range a The rows to sort | sort_column?* a Column number in the range, or a range | is_ascending?* b TRUE for smallest first, FALSE for largest first',
  'Sorts rows and shows the result somewhere else, leaving the original as it was.', 'SORT(A2:B11, 1, TRUE)', (ctx, range: Value, ...args: unknown[]) => {
    const source = toArray(ctx, range);
    const rows = toRows(source);
    return fromRows(sortedOrder(sortKeys(ctx, source, args), source.rows).map((i) => rows[i]));
  }, { arrayArgs: true });

fn('SORTN', 'range a The rows to sort | n? n How many rows to give; 1 if left out | display_ties_mode? n 0 just n rows, 1 also ties with the last row, 2 drop duplicates first, 3 n different rows and all their duplicates | sort_column?* a Column number in the range, or a range | is_ascending?* b TRUE for smallest first, FALSE for largest first',
  'The first few rows after sorting.', 'SORTN(A2:B20, 3, 0, 2, FALSE)', (ctx, range: Value, count = 1, ties = 0, ...args: unknown[]) => {
    const source = toArray(ctx, range);
    const n = Math.trunc(count);
    if (n < 1) throw errors.num('The number of rows must be at least 1.');
    if (![0, 1, 2, 3].includes(ties)) throw errors.num('The ties mode must be 0, 1, 2 or 3.');
    const rows = toRows(source);
    const keys = sortKeys(ctx, source, args);
    const order = sortedOrder(keys, source.rows);
    const isTie = (i: number): boolean => i > 0 && compareBy(keys, order[i - 1], order[i]) === 0;
    let distinct = 0;
    const kept = order.filter((row, i) => {
      if (!isTie(i)) distinct += 1;
      if (ties === 0) return i < n;
      if (ties === 1) return i < n || compareBy(keys, order[n - 1], row) === 0;
      return ties === 2 ? !isTie(i) && distinct <= n : distinct <= n;
    });
    return fromRows(kept.map((i) => rows[i]));
  }, { arrayArgs: true });

fn('UNIQUE', 'range a The rows to look through | by_column? b TRUE to compare columns instead of rows | exactly_once? b TRUE to keep only rows that appear once', 'Removes repeated rows.', 'UNIQUE(A2:A20)',
  (ctx, range: Value, byColumn = false, once = false) => {
    const source = toArray(ctx, range);
    const rows = toRows(source);
    const lines = byColumn ? Array.from({ length: source.cols }, (_, c) => rows.map((row) => row[c])) : rows;
    const keys = lines.map((cells) => cells.map(identityKey).join('\u0000'));
    const counts = new Map<string, number>();
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    const kept = lines.filter((_, i) => keys.indexOf(keys[i]) === i && (!once || counts.get(keys[i]) === 1));
    if (!kept.length) throw errors.na('Every row appears more than once.');
    return byColumn ? fromRows(rows.map((_, r) => kept.map((cells) => cells[r]))) : fromRows(kept);
  });

