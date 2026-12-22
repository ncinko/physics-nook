/** Where cells are on screen, and what is under the pointer. */
import type { CellPos, CellRange } from '../../lib/sheets/address';
import { HEADER_HEIGHT, HEADER_WIDTH } from '../../lib/sheets/layout';
import type { AxisLayout } from '../../lib/sheets/layout';
import { isFullCols, isFullRows, lastRange } from '../../lib/sheets/selection';
import type { Session } from '../../lib/sheets/session';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Hit {
  zone: 'corner' | 'colHeader' | 'rowHeader' | 'cell';
  row: number;
  col: number;
  /** In a header: the line whose far edge can be dragged here. */
  resize: number | null;
  /** In a header: hidden lines, first to last, that a click here shows. */
  unhide: [number, number] | null;
  /** On the small square that extends the selection. */
  fillHandle: boolean;
  /** On the outline of the selection, which can be dragged to move the cells. */
  edge: boolean;
}

const RESIZE_REACH = 4;
const UNHIDE_REACH = 14;

/** Works in the grid's own pixels, before zooming. */
export class GridGeometry {
  readonly session: Session;
  readonly width: number;
  readonly height: number;
  readonly scrollX: number;
  readonly scrollY: number;
  readonly frozenWidth: number;
  readonly frozenHeight: number;

  constructor(session: Session, width: number, height: number, scrollX: number, scrollY: number) {
    this.session = session;
    this.width = width;
    this.height = height;
    this.scrollX = scrollX;
    this.scrollY = scrollY;
    const { sheet, shape } = session;
    this.frozenWidth = shape.cols.offset(Math.min(sheet.frozenCols, sheet.cols));
    this.frozenHeight = shape.rows.offset(Math.min(sheet.frozenRows, sheet.rows));
  }

  get rows(): AxisLayout {
    return this.session.shape.rows;
  }

  get cols(): AxisLayout {
    return this.session.shape.cols;
  }

  /** Left edge of a column on screen. */
  colX(col: number): number {
    return HEADER_WIDTH + this.cols.offset(col) - (col < this.session.sheet.frozenCols ? 0 : this.scrollX);
  }

  rowY(row: number): number {
    return HEADER_HEIGHT + this.rows.offset(row) - (row < this.session.sheet.frozenRows ? 0 : this.scrollY);
  }

  cellRect(row: number, col: number): Rect {
    return { x: this.colX(col), y: this.rowY(row), width: this.cols.size(col), height: this.rows.size(row) };
  }

  /** A range that crosses the frozen line stretches or shrinks as the rest scrolls. */
  rangeRect(range: CellRange): Rect {
    const { frozenRows, frozenCols } = this.session.sheet;
    const x = this.colX(range.c1);
    const y = this.rowY(range.r1);
    let right = this.colX(range.c2) + this.cols.size(range.c2);
    let bottom = this.rowY(range.r2) + this.rows.size(range.r2);
    if (range.c1 < frozenCols && range.c2 >= frozenCols) right = Math.max(right, HEADER_WIDTH + this.frozenWidth);
    if (range.r1 < frozenRows && range.r2 >= frozenRows) bottom = Math.max(bottom, HEADER_HEIGHT + this.frozenHeight);
    return { x, y, width: right - x, height: bottom - y };
  }

  colAt(x: number): number {
    const inside = x - HEADER_WIDTH;
    return this.cols.at(inside < this.frozenWidth ? inside : inside + this.scrollX);
  }

  rowAt(y: number): number {
    const inside = y - HEADER_HEIGHT;
    return this.rows.at(inside < this.frozenHeight ? inside : inside + this.scrollY);
  }

  posAt(x: number, y: number): CellPos {
    return { row: this.rowAt(y), col: this.colAt(x) };
  }

  /** The boundary between lines nearest the pointer, for dropping moved rows and columns. */
  boundaryAt(axis: 'row' | 'col', x: number, y: number): number {
    const line = axis === 'row' ? this.rowAt(y) : this.colAt(x);
    const start = axis === 'row' ? this.rowY(line) : this.colX(line);
    const size = axis === 'row' ? this.rows.size(line) : this.cols.size(line);
    return (axis === 'row' ? y : x) > start + size / 2 ? line + 1 : line;
  }

  private headerHit(axis: 'row' | 'col', position: number, line: number): Pick<Hit, 'resize' | 'unhide'> {
    const layout = axis === 'row' ? this.rows : this.cols;
    const start = axis === 'row' ? this.rowY(line) : this.colX(line);
    const end = start + layout.size(line);
    const hiddenAfter = (from: number): [number, number] | null => {
      let to = from;
      while (to + 1 < layout.count && layout.size(to + 1) === 0) to += 1;
      return this.session.hasHidden(axis, from + 1, to) ? [from + 1, to] : null;
    };
    const next = hiddenAfter(line);
    if (next && position > end - UNHIDE_REACH && position <= end - RESIZE_REACH) return { resize: null, unhide: next };
    let before = line - 1;
    while (before >= 0 && layout.size(before) === 0) before -= 1;
    if (this.session.hasHidden(axis, before + 1, line - 1) && position < start + UNHIDE_REACH && position >= start + RESIZE_REACH) return { resize: null, unhide: [before + 1, line - 1] };
    if (position >= end - RESIZE_REACH) return { resize: line, unhide: null };
    if (position < start + RESIZE_REACH && before >= 0) return { resize: before, unhide: null };
    return { resize: null, unhide: null };
  }

  hit(x: number, y: number): Hit {
    const base = { row: this.rowAt(y), col: this.colAt(x), resize: null, unhide: null, fillHandle: false, edge: false };
    if (x < HEADER_WIDTH && y < HEADER_HEIGHT) return { ...base, zone: 'corner' };
    if (y < HEADER_HEIGHT) return { ...base, zone: 'colHeader', ...this.headerHit('col', x, base.col) };
    if (x < HEADER_WIDTH) return { ...base, zone: 'rowHeader', ...this.headerHit('row', y, base.row) };
    const { selection, sheet } = this.session;
    if (selection.ranges.length > 1) return { ...base, zone: 'cell' };
    const range = lastRange(selection);
    const rect = this.rangeRect(range);
    const right = rect.x + rect.width;
    const bottom = rect.y + rect.height;
    const handle = this.handleAt(range);
    const fillHandle = handle !== null && Math.abs(x - handle.x) <= 5 && Math.abs(y - handle.y) <= 5;
    const near = (a: number, b: number): boolean => Math.abs(a - b) <= 2.5;
    const edge =
      !fillHandle && !isFullRows(sheet, range) && !isFullCols(sheet, range) &&
      x >= rect.x - 2.5 && x <= right + 2.5 && y >= rect.y - 2.5 && y <= bottom + 2.5 &&
      (near(x, rect.x) || near(x, right) || near(y, rect.y) || near(y, bottom));
    return { ...base, zone: 'cell', fillHandle, edge };
  }

  /** Centre of the fill handle, or null when its corner is scrolled away. */
  handleAt(range: CellRange): { x: number; y: number } | null {
    const { sheet } = this.session;
    const x = this.colX(range.c2) + this.cols.size(range.c2);
    const y = this.rowY(range.r2) + this.rows.size(range.r2);
    if (range.c2 >= sheet.frozenCols && x < HEADER_WIDTH + this.frozenWidth) return null;
    if (range.r2 >= sheet.frozenRows && y < HEADER_HEIGHT + this.frozenHeight) return null;
    // At the last row or column the handle moves inside, where it can be reached.
    return { x: range.c2 === sheet.cols - 1 ? x - 3 : x, y: range.r2 === sheet.rows - 1 ? y - 3 : y };
  }

  /** The scroll position that brings a cell fully into view. */
  scrollFor({ row, col }: CellPos): { left: number; top: number } {
    const { sheet } = this.session;
    let left = this.scrollX;
    let top = this.scrollY;
    if (col >= sheet.frozenCols) {
      const start = this.cols.offset(col);
      const room = this.width - HEADER_WIDTH;
      left = Math.max(Math.min(left, start - this.frozenWidth), start + Math.min(this.cols.size(col), room - this.frozenWidth) - room);
    }
    if (row >= sheet.frozenRows) {
      const start = this.rows.offset(row);
      const room = this.height - HEADER_HEIGHT;
      top = Math.max(Math.min(top, start - this.frozenHeight), start + Math.min(this.rows.size(row), room - this.frozenHeight) - room);
    }
    return { left, top };
  }
}
