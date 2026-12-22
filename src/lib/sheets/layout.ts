/** Where rows and columns sit, in pixels. */
import type { LineInfo, Sheet } from './workbook.ts';

export const ROW_HEIGHT = 21;
export const COL_WIDTH = 100;
export const LINE_HEIGHT = 17;
export const HEADER_HEIGHT = 24;
export const HEADER_WIDTH = 46;

/** Row height for text with this many lines. */
export const textHeight = (lines: number): number => ROW_HEIGHT + (lines - 1) * LINE_HEIGHT;

/** Positions along one axis. Only lines with their own size are stored, so 50,000 rows cost nothing. */
export class AxisLayout {
  readonly count: number;
  private readonly base: number;
  private readonly lines: number[] = [];
  private readonly sizes: number[] = [];
  /** Extra length added by all the special lines up to and including each one. */
  private readonly extra: number[] = [];

  constructor(count: number, base: number, info: ReadonlyMap<number, LineInfo>) {
    this.count = count;
    this.base = base;
    let extra = 0;
    for (const [line, { size, hidden }] of [...info].sort((a, b) => a[0] - b[0])) {
      if (line >= count) break;
      const actual = hidden ? 0 : (size ?? base);
      extra += actual - base;
      this.lines.push(line);
      this.sizes.push(actual);
      this.extra.push(extra);
    }
  }

  /** How many special lines come before `line`. */
  private before(line: number): number {
    let lo = 0;
    let hi = this.lines.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.lines[mid] < line) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  size(line: number): number {
    const i = this.before(line);
    return this.lines[i] === line ? this.sizes[i] : this.base;
  }

  /** Distance from the start to the near edge of `line`. */
  offset(line: number): number {
    const i = this.before(line);
    return line * this.base + (i ? this.extra[i - 1] : 0);
  }

  get total(): number {
    return this.offset(this.count);
  }

  /** The visible line at a distance from the start, held inside the sheet. */
  at(position: number): number {
    let lo = 0;
    let hi = this.count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.offset(mid) <= position) lo = mid;
      else hi = mid - 1;
    }
    while (lo > 0 && this.size(lo) === 0) lo -= 1;
    return this.size(lo) === 0 ? this.next(lo, 1) : lo;
  }

  /** The nearest visible line from `line` in a direction, or `line` itself when there is none. */
  next(line: number, step: 1 | -1): number {
    for (let i = line + step; i >= 0 && i < this.count; i += step) if (this.size(i) > 0) return i;
    return line;
  }
}

export const rowLayout = (sheet: Sheet): AxisLayout => new AxisLayout(sheet.rows, ROW_HEIGHT, sheet.rowInfo);
export const colLayout = (sheet: Sheet): AxisLayout => new AxisLayout(sheet.cols, COL_WIDTH, sheet.colInfo);
