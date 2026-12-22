/** Where rows and columns sit, in pixels. */
import { cellKey } from './address.ts';
import { displayText } from './display.ts';
import type { Engine } from './engine.ts';
import { isCovered, mergeAt } from './merges.ts';
import { DEFAULT_SIZE, lineHeight, wrapText } from './styles.ts';
import type { CellStyle, LineInfo, Sheet } from './workbook.ts';

export const ROW_HEIGHT = 21;
export const COL_WIDTH = 100;
export const HEADER_HEIGHT = 24;
export const HEADER_WIDTH = 46;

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
    for (const [line, { size, hidden, filtered }] of [...info].sort((a, b) => a[0] - b[0])) {
      if (line >= count) break;
      const actual = hidden || filtered ? 0 : (size ?? base);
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

/** Measures one line of text in pixels. The interface supplies one that knows the real fonts. */
export type Measure = (text: string, style: CellStyle | undefined) => number;
export const roughMeasure: Measure = (text, style) => text.length * 0.7 * (style?.size ?? DEFAULT_SIZE);

/** Heights of rows that need more than one line of ordinary text and whose height nobody set. */
const neededHeights = (engine: Engine, sheet: Sheet, cols: AxisLayout, measure: Measure): Map<number, number> => {
  const heights = new Map<number, number>();
  const width = cellKey(1, 0);
  for (const [key, cell] of sheet.cells) {
    const { style, v } = cell;
    const wraps = style?.wrap === 'wrap';
    const tall = wraps || (style?.size ?? DEFAULT_SIZE) > DEFAULT_SIZE || style?.rotate !== undefined;
    if (!tall && !(typeof v === 'string' && v.includes('\n')) && !cell.f?.includes('CHAR(10)')) continue;
    const row = Math.floor(key / width);
    if (sheet.rowInfo.get(row)?.size !== undefined) continue;
    const col = key - row * width;
    const merge = mergeAt(sheet.merges, row, col);
    if (merge && (merge.r1 !== merge.r2 || isCovered(sheet.merges, row, col))) continue;
    const line = lineHeight(style?.size);
    let height = line + 4;
    const value = engine.value(sheet.id, row, col);
    if (value !== null) {
      const text = displayText(value, style?.numberFormat);
      const room = (merge ? cols.offset(merge.c2 + 1) - cols.offset(merge.c1) : cols.size(col)) - 8;
      if (style?.rotate) height = Math.abs(Math.sin((style.rotate * Math.PI) / 180)) * measure(text, style) + line + 4;
      else height = (wraps ? wrapText(text, room, (part) => measure(part, style)) : text.split('\n')).length * line + 4;
    }
    if (height > Math.max(ROW_HEIGHT, heights.get(row) ?? 0)) heights.set(row, Math.min(2000, Math.ceil(height)));
  }
  return heights;
};

export const rowLayout = (engine: Engine, sheet: Sheet, cols: AxisLayout, measure: Measure): AxisLayout => {
  const heights = neededHeights(engine, sheet, cols, measure);
  if (!heights.size) return new AxisLayout(sheet.rows, ROW_HEIGHT, sheet.rowInfo);
  const info = new Map(sheet.rowInfo);
  for (const [row, size] of heights) info.set(row, { ...info.get(row), size });
  return new AxisLayout(sheet.rows, ROW_HEIGHT, info);
};
export const colLayout = (sheet: Sheet): AxisLayout => new AxisLayout(sheet.cols, COL_WIDTH, sheet.colInfo);
