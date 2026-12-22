/**
 * Finds the formulas that read a given cell. A range is stored once, cut into
 * a few power-of-two blocks, so SUM(B2:B20000) costs about as much as SUM(B2:B3).
 */
import { MAX_COLS, MAX_ROWS, cellKey } from './address.ts';
import type { CellRange } from './address.ts';

const COL_LEVELS = 16;

/** Splits lo..hi into aligned blocks of size 2^level. */
const blocks = (lo: number, hi: number, visit: (level: number, block: number) => void): void => {
  let at = lo;
  while (at <= hi) {
    let level = 0;
    while (at % 2 ** (level + 1) === 0 && at + 2 ** (level + 1) - 1 <= hi) level += 1;
    visit(level, at / 2 ** level);
    at += 2 ** level;
  }
};

export class DependencyIndex<T> {
  private readonly cells = new Map<number, Set<T>>();
  private readonly ranges = new Map<number, Set<T>>();
  /** How many entries use each pair of block sizes, so lookups skip the rest. */
  private readonly shapes = new Map<number, number>();

  private static key(shape: number, rowBlock: number, colBlock: number): number {
    return (shape * MAX_ROWS + rowBlock) * MAX_COLS + colBlock;
  }

  private forBlocks(range: CellRange, visit: (key: number, shape: number) => void): void {
    blocks(range.c1, Math.min(range.c2, MAX_COLS - 1), (colLevel, colBlock) => {
      blocks(range.r1, Math.min(range.r2, MAX_ROWS - 1), (rowLevel, rowBlock) => {
        const shape = rowLevel * COL_LEVELS + colLevel;
        visit(DependencyIndex.key(shape, rowBlock, colBlock), shape);
      });
    });
  }

  add(range: CellRange, item: T): void {
    if (range.r1 === range.r2 && range.c1 === range.c2) {
      const key = cellKey(range.r1, range.c1);
      const set = this.cells.get(key);
      if (set) set.add(item);
      else this.cells.set(key, new Set([item]));
      return;
    }
    this.forBlocks(range, (key, shape) => {
      let set = this.ranges.get(key);
      if (!set) this.ranges.set(key, (set = new Set()));
      if (set.has(item)) return;
      set.add(item);
      this.shapes.set(shape, (this.shapes.get(shape) ?? 0) + 1);
    });
  }

  remove(range: CellRange, item: T): void {
    if (range.r1 === range.r2 && range.c1 === range.c2) {
      const key = cellKey(range.r1, range.c1);
      const set = this.cells.get(key);
      if (set?.delete(item) && !set.size) this.cells.delete(key);
      return;
    }
    this.forBlocks(range, (key, shape) => {
      const set = this.ranges.get(key);
      if (!set?.delete(item)) return;
      if (!set.size) this.ranges.delete(key);
      const left = this.shapes.get(shape)! - 1;
      if (left) this.shapes.set(shape, left);
      else this.shapes.delete(shape);
    });
  }

  /** `seen` remembers blocks already visited during one search, across many cells. */
  dependents(row: number, col: number, seen: Set<number>, visit: (item: T) => void): void {
    this.cells.get(cellKey(row, col))?.forEach(visit);
    for (const shape of this.shapes.keys()) {
      const rowBlock = Math.floor(row / 2 ** Math.floor(shape / COL_LEVELS));
      const colBlock = Math.floor(col / 2 ** (shape % COL_LEVELS));
      const key = DependencyIndex.key(shape, rowBlock, colBlock);
      if (seen.has(key)) continue;
      const set = this.ranges.get(key);
      if (!set) continue;
      seen.add(key);
      set.forEach(visit);
    }
  }
}
