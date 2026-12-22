/** Which cells are selected, and how keys move the selection. */
import type { CellPos, CellRange } from './address.ts';
import type { AxisLayout } from './layout.ts';
import type { Sheet } from './workbook.ts';

export interface Selection {
  /** The cell that typing goes into. Always inside the last range. */
  active: CellPos;
  /** Fixed corner of the last range; Shift moves the opposite one. */
  anchor: CellPos;
  focus: CellPos;
  ranges: CellRange[];
}

export const span = (a: CellPos, b: CellPos): CellRange => ({
  r1: Math.min(a.row, b.row),
  c1: Math.min(a.col, b.col),
  r2: Math.max(a.row, b.row),
  c2: Math.max(a.col, b.col),
});

export const single = (pos: CellPos): CellRange => ({ r1: pos.row, c1: pos.col, r2: pos.row, c2: pos.col });

export const selectCell = (pos: CellPos): Selection => ({ active: pos, anchor: pos, focus: pos, ranges: [single(pos)] });

export const selectRange = (range: CellRange, active: CellPos = { row: range.r1, col: range.c1 }): Selection => ({
  active,
  anchor: { row: range.r1, col: range.c1 },
  focus: { row: range.r2, col: range.c2 },
  ranges: [range],
});

/** Shift+click or Shift+arrow: moves the free corner of the last range. */
export const extendTo = (selection: Selection, focus: CellPos): Selection => ({
  ...selection,
  active: selection.anchor,
  focus,
  ranges: [...selection.ranges.slice(0, -1), span(selection.anchor, focus)],
});

/** Ctrl+click: starts another range. */
export const addRange = (selection: Selection, pos: CellPos): Selection => ({
  active: pos, anchor: pos, focus: pos, ranges: [...selection.ranges, single(pos)],
});

export const lastRange = (selection: Selection): CellRange => selection.ranges[selection.ranges.length - 1];

export const isFullRows = (sheet: Sheet, range: CellRange): boolean => range.c1 === 0 && range.c2 === sheet.cols - 1;
export const isFullCols = (sheet: Sheet, range: CellRange): boolean => range.r1 === 0 && range.r2 === sheet.rows - 1;

/** Keeps a selection inside a sheet that may have become smaller. */
export const clampSelection = (selection: Selection, sheet: Sheet): Selection => {
  const fit = (pos: CellPos): CellPos => ({ row: Math.min(pos.row, sheet.rows - 1), col: Math.min(pos.col, sheet.cols - 1) });
  return {
    active: fit(selection.active),
    anchor: fit(selection.anchor),
    focus: fit(selection.focus),
    ranges: selection.ranges.map((range) => ({
      r1: Math.min(range.r1, sheet.rows - 1),
      c1: Math.min(range.c1, sheet.cols - 1),
      r2: Math.min(range.r2, sheet.rows - 1),
      c2: Math.min(range.c2, sheet.cols - 1),
    })),
  };
};

export type Direction = 'up' | 'down' | 'left' | 'right';
export const STEPS: Record<Direction, readonly [row: number, col: number]> = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] };

export interface GridShape {
  rows: AxisLayout;
  cols: AxisLayout;
  isFilled: (row: number, col: number) => boolean;
  /** Under a merge, other than its first cell. */
  isCovered: (row: number, col: number) => boolean;
}

/** One step, passing over hidden rows and columns. */
export const stepFrom = (shape: GridShape, from: CellPos, direction: Direction): CellPos => {
  const [dr, dc] = STEPS[direction];
  return dr ? { row: shape.rows.next(from.row, dr as 1 | -1), col: from.col } : { row: from.row, col: shape.cols.next(from.col, dc as 1 | -1) };
};

/** Ctrl+arrow: to the end of this block of data, or across a gap to the next one. */
export const jumpFrom = (shape: GridShape, from: CellPos, direction: Direction): CellPos => {
  let at = from;
  let next = stepFrom(shape, at, direction);
  const moved = (): boolean => next.row !== at.row || next.col !== at.col;
  const inside = shape.isFilled(at.row, at.col) && shape.isFilled(next.row, next.col);
  while (moved()) {
    if (inside && !shape.isFilled(next.row, next.col)) return at;
    at = next;
    if (!inside && shape.isFilled(at.row, at.col)) return at;
    next = stepFrom(shape, at, direction);
  }
  return at;
};

/** Tab and Enter inside a selected block go round its cells, then on to the next block. */
export const cycleWithin = (selection: Selection, shape: GridShape, byRow: boolean, step: 1 | -1): CellPos => {
  const { ranges, active } = selection;
  let index = ranges.findLastIndex((r) => active.row >= r.r1 && active.row <= r.r2 && active.col >= r.c1 && active.col <= r.c2);
  let range = ranges[Math.max(0, index)];
  let { row, col } = active;
  const total = ranges.reduce((sum, r) => sum + (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1), 0);
  for (let i = 0; i < total; i += 1) {
    if (byRow) {
      row += step;
      if (row > range.r2 || row < range.r1) {
        row = step > 0 ? range.r1 : range.r2;
        col += step;
      }
    } else {
      col += step;
      if (col > range.c2 || col < range.c1) {
        col = step > 0 ? range.c1 : range.c2;
        row += step;
      }
    }
    if (row > range.r2 || row < range.r1 || col > range.c2 || col < range.c1) {
      index = (index + step + ranges.length) % ranges.length;
      range = ranges[index];
      row = step > 0 ? range.r1 : range.r2;
      col = step > 0 ? range.c1 : range.c2;
    }
    if (shape.rows.size(row) > 0 && shape.cols.size(col) > 0 && !shape.isCovered(row, col)) break;
  }
  return { row, col };
};
