/** Merged cells. The top left cell of a merge stands for all of it. */
import { contains, intersects } from './address.ts';
import type { CellPos, CellRange } from './address.ts';

export const mergeAt = (merges: readonly CellRange[], row: number, col: number): CellRange | null => {
  for (const merge of merges) if (contains(merge, row, col)) return merge;
  return null;
};

export const isCovered = (merges: readonly CellRange[], row: number, col: number): boolean => {
  const merge = mergeAt(merges, row, col);
  return merge !== null && (merge.r1 !== row || merge.c1 !== col);
};

export const mergeStart = (merges: readonly CellRange[], pos: CellPos): CellPos => {
  const merge = mergeAt(merges, pos.row, pos.col);
  return merge ? { row: merge.r1, col: merge.c1 } : pos;
};

/** Grows a range until it cuts through no merge. */
export const expandRange = (merges: readonly CellRange[], range: CellRange): CellRange => {
  let out = range;
  for (let grew = merges.length > 0; grew;) {
    grew = false;
    for (const merge of merges) {
      if (!intersects(out, merge)) continue;
      const next = {
        r1: Math.min(out.r1, merge.r1), c1: Math.min(out.c1, merge.c1), r2: Math.max(out.r2, merge.r2), c2: Math.max(out.c2, merge.c2),
      };
      if (next.r1 !== out.r1 || next.c1 !== out.c1 || next.r2 !== out.r2 || next.c2 !== out.c2) {
        out = next;
        grew = true;
      }
    }
  }
  return out;
};
