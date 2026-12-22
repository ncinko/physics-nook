/** The fill handle: copying formulas and continuing series. */
import { cellKey } from './address.ts';
import type { CellRange } from './address.ts';
import type { CellChange } from './commands.ts';
import { MONTHS, WEEKDAYS, addMonths, dateParts } from './dates.ts';
import { isDatePattern } from './numberFormat.ts';
import { shiftFormula } from './rewrite.ts';
import { hasContent } from './workbook.ts';
import type { Cell, Sheet } from './workbook.ts';

/** The value `steps` whole copies of the group away, for item `index` of the group. */
type Series = (index: number, steps: number) => number | string;

const tidy = (value: number): number => Number(value.toPrecision(15));

/** The common step between values, or null when they are not evenly spaced. */
const evenStep = (values: readonly number[]): number | null => {
  const step = (values[values.length - 1] - values[0]) / (values.length - 1);
  const slack = 1e-9 * Math.max(...values.map(Math.abs), Math.abs(step));
  return values.every((value, i) => Math.abs(value - (values[0] + i * step)) <= slack) ? step : null;
};

const numberSeries = (values: readonly number[], isDate: boolean): Series | null => {
  const n = values.length;
  if (n === 1) return isDate ? (_, steps) => values[0] + steps : null;
  if (isDate && values.every(Number.isInteger)) {
    const parts = values.map(dateParts);
    const months = parts.map((p) => p.year * 12 + p.month);
    const step = evenStep(months);
    if (step && Number.isInteger(step) && parts.every((p) => p.day === parts[0].day)) {
      return (i, steps) => addMonths(values[0], (i + n * steps) * step);
    }
  }
  const step = evenStep(values);
  return step === null ? null : (i, steps) => tidy(values[0] + (i + n * steps) * step);
};

const LISTS = [WEEKDAYS, WEEKDAYS.map((d) => d.slice(0, 3)), MONTHS, MONTHS.map((m) => m.slice(0, 3))];

const nameSeries = (values: readonly string[]): Series | null => {
  for (const list of LISTS) {
    const at = values.map((value) => list.findIndex((name) => name.toLowerCase() === value.toLowerCase()));
    if (at.includes(-1)) continue;
    const step = at.length === 1 ? 1 : (((at[1] - at[0]) % list.length) + list.length) % list.length;
    if (at.some((position, i) => position !== (at[0] + i * step) % list.length)) return null;
    const upper = values[0] === values[0].toUpperCase();
    return (i, steps) => {
      const position = (at[0] + (i + at.length * steps) * step) % list.length;
      const name = list[(position + list.length) % list.length];
      return upper ? name.toUpperCase() : name;
    };
  }
  return null;
};

const NUMBERED = /^(.*?)(\d{1,15})$/s;

/** "Trial 1", "Trial 2": the same words with a number at the end. */
const numberedSeries = (values: readonly string[]): Series | null => {
  const parts = values.map((value) => NUMBERED.exec(value));
  if (parts.some((part) => !part || part[1] !== parts[0]![1])) return null;
  const [, words, digits] = parts[0]!;
  const numbers = parts.map((part) => Number(part![2]));
  const step = numbers.length === 1 ? 1 : evenStep(numbers);
  if (step === null) return null;
  const width = digits.startsWith('0') ? digits.length : 0;
  return (i, steps) => `${words}${String(Math.abs(numbers[0] + (i + numbers.length * steps) * step)).padStart(width, '0')}`;
};

interface Item {
  cell: Cell | undefined;
  series: Series | null;
  /** Position inside its group, for `series`. */
  index: number;
}

const kindOf = (cell: Cell | undefined): string => {
  if (!hasContent(cell)) return 'blank';
  if (cell.f !== undefined) return 'formula';
  if (typeof cell.v === 'number') return cell.style?.numberFormat && isDatePattern(cell.style.numberFormat) ? 'date' : 'number';
  return typeof cell.v === 'string' ? 'text' : 'boolean';
};

/** Splits a line of source cells into runs of one kind and finds the series in each. */
const readLine = (cells: readonly (Cell | undefined)[], copyOnly: boolean): Item[] => {
  const items: Item[] = [];
  for (let start = 0; start < cells.length;) {
    const kind = kindOf(cells[start]);
    let end = start + 1;
    while (end < cells.length && kindOf(cells[end]) === kind) end += 1;
    const group = cells.slice(start, end);
    let series: Series | null = null;
    if (!copyOnly) {
      if (kind === 'number' || kind === 'date') series = numberSeries(group.map((cell) => cell!.v as number), kind === 'date');
      else if (kind === 'text') {
        const values = group.map((cell) => cell!.v as string);
        series = nameSeries(values) ?? numberedSeries(values);
      }
    }
    group.forEach((cell, index) => items.push({ cell, series, index }));
    start = end;
  }
  return items;
};

export type FillDirection = 'down' | 'up' | 'right' | 'left';

export const fillDirection = (source: CellRange, target: CellRange): FillDirection | null =>
  target.r2 > source.r2 ? 'down' : target.r1 < source.r1 ? 'up' : target.c2 > source.c2 ? 'right' : target.c1 < source.c1 ? 'left' : null;

/**
 * The cells to change when `source` is dragged out to `target`, which includes
 * it. `copyOnly` repeats the values instead of continuing them (Ctrl+D, Ctrl+R).
 */
export const fillCells = (sheet: Sheet, source: CellRange, target: CellRange, copyOnly = false): CellChange[] => {
  const direction = fillDirection(source, target);
  if (!direction) return [];
  const vertical = direction === 'down' || direction === 'up';
  const [from, to] = vertical ? [source.r1, source.r2] : [source.c1, source.c2];
  const length = to - from + 1;
  const [first, last] =
    direction === 'down' ? [to + 1, target.r2]
    : direction === 'right' ? [to + 1, target.c2]
    : direction === 'up' ? [target.r1, from - 1]
    : [target.c1, from - 1];
  const changes: CellChange[] = [];
  for (let line = vertical ? source.c1 : source.r1; line <= (vertical ? source.c2 : source.r2); line += 1) {
    const cells = Array.from({ length }, (_, i): Cell | undefined => {
      const cell = sheet.cells.get(vertical ? cellKey(from + i, line) : cellKey(line, from + i));
      if (cell?.note === undefined) return cell;
      // A note belongs to its own cell.
      const { note: _note, ...rest } = cell;
      return rest;
    });
    const items = readLine(cells, copyOnly);
    for (let position = first; position <= last; position += 1) {
      const steps = Math.floor((position - from) / length);
      const offset = position - from - steps * length;
      const { cell, series, index } = items[offset];
      const row = vertical ? position : line;
      const col = vertical ? line : position;
      if (!cell) changes.push({ row, col, cell: null });
      else if (cell.f !== undefined) {
        const distance = steps * length;
        changes.push({ row, col, cell: { ...cell, f: shiftFormula(cell.f, vertical ? distance : 0, vertical ? 0 : distance) } });
      } else changes.push({ row, col, cell: series ? { ...cell, v: series(index, steps) } : cell });
    }
  }
  return changes;
};

/** How far double-clicking the fill handle goes: to the end of the data beside the selection. */
export const autoFillEnd = (isFilled: (row: number, col: number) => boolean, rows: number, cols: number, source: CellRange): number => {
  for (const col of [source.c1 - 1, source.c2 + 1]) {
    if (col < 0 || col >= cols) continue;
    let row = source.r2;
    while (row + 1 < rows && isFilled(row + 1, col)) row += 1;
    if (row > source.r2) return row;
  }
  return source.r2;
};
