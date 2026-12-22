/**
 * Changing the references inside a formula's text. Only the references are
 * replaced; spacing, case and everything else stay as the person typed them.
 */
import { MAX_COLS, MAX_ROWS, colName, quoteSheetName } from './address.ts';
import type { CellRange } from './address.ts';
import { tokenize } from './parser.ts';
import type { RefCorner, RefNode } from './parser.ts';

const cornerText = (corner: RefCorner): string =>
  (corner.col === null ? '' : `${corner.absCol ? '$' : ''}${colName(corner.col)}`) +
  (corner.row === null ? '' : `${corner.absRow ? '$' : ''}${corner.row + 1}`);

export type RefParts = Pick<RefNode, 'sheet' | 'a' | 'b'>;

export const refText = (ref: RefParts): string =>
  (ref.sheet === undefined ? '' : `${quoteSheetName(ref.sheet)}!`) +
  cornerText(ref.a) +
  (ref.b ? `:${cornerText(ref.b)}` : '');

/** `change` returns new parts, 'lost' for #REF!, or null to leave the reference alone. */
const mapRefs = (formula: string, change: (ref: RefNode) => RefParts | 'lost' | null): string => {
  let out = '';
  let last = 0;
  for (const { ref } of tokenize(formula)) {
    if (!ref) continue;
    const next = change(ref);
    if (!next) continue;
    out += formula.slice(last, ref.start) + (next === 'lost' ? '#REF!' : refText(next));
    last = ref.end;
  }
  return last === 0 ? formula : out + formula.slice(last);
};

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Copy and fill: relative parts move with the formula, `$` parts stay. */
export const shiftFormula = (formula: string, dRow: number, dCol: number): string => {
  if (dRow === 0 && dCol === 0) return formula;
  let lost = false;
  const shift = (corner: RefCorner): RefCorner => {
    const row = corner.row === null || corner.absRow ? corner.row : corner.row + dRow;
    const col = corner.col === null || corner.absCol ? corner.col : corner.col + dCol;
    if ((row ?? 0) < 0 || (row ?? 0) >= MAX_ROWS || (col ?? 0) < 0 || (col ?? 0) >= MAX_COLS) lost = true;
    return { ...corner, row, col };
  };
  return mapRefs(formula, (ref) => {
    lost = false;
    const next = { sheet: ref.sheet, a: shift(ref.a), ...(ref.b ? { b: shift(ref.b) } : {}) };
    return lost ? 'lost' : next;
  });
};

export type Axis = 'row' | 'col';

/** An interval after inserting (count > 0) or deleting (count < 0) at `at`; null when nothing is left. */
export const adjustSpan = (lo: number, hi: number, at: number, count: number): [number, number] | null => {
  if (count > 0) return [lo >= at ? lo + count : lo, hi >= at ? hi + count : hi];
  const end = at - count;
  const newLo = lo < at ? lo : Math.max(at, lo + count);
  const newHi = hi < at ? hi : hi < end ? at - 1 : hi + count;
  return newLo <= newHi ? [newLo, newHi] : null;
};

/** Inserting or deleting rows or columns on `sheet`, for a formula that lives on `home`. */
export const adjustFormula = (
  formula: string,
  home: string,
  sheet: string,
  axis: Axis,
  at: number,
  count: number,
): string =>
  mapRefs(formula, (ref) => {
    if (!sameName(ref.sheet ?? home, sheet)) return null;
    const first = ref.a[axis];
    const second = ref.b ? ref.b[axis] : first;
    if (first === null && second === null) return null;
    const flipped = first !== null && second !== null && first > second;
    const lo = (flipped ? second : first) ?? 0;
    const hi = (flipped ? first : second) ?? Infinity;
    const span = adjustSpan(lo, hi, at, count);
    if (!span) return 'lost';
    if (span[0] === lo && span[1] === hi) return null;
    const limit = axis === 'row' ? MAX_ROWS : MAX_COLS;
    if (span[0] >= limit || (span[1] >= limit && span[1] !== Infinity)) return 'lost';
    const [newFirst, newSecond] = flipped ? [span[1], span[0]] : span;
    return {
      sheet: ref.sheet,
      a: { ...ref.a, [axis]: first === null ? null : newFirst },
      ...(ref.b ? { b: { ...ref.b, [axis]: second === null ? null : newSecond } } : {}),
    };
  });

/** A corner pair as a closed range; open sides reach the edge of the grid. */
export const refRange = (ref: RefParts): CellRange => {
  const { a, b } = ref;
  if (!b) return { r1: a.row!, c1: a.col!, r2: a.row!, c2: a.col! };
  const span = (p: number | null, q: number | null, max: number): [number, number] =>
    p !== null && q !== null ? [Math.min(p, q), Math.max(p, q)] : [p ?? q ?? 0, max - 1];
  const [r1, r2] = span(a.row, b.row, MAX_ROWS);
  const [c1, c2] = span(a.col, b.col, MAX_COLS);
  return { r1, c1, r2, c2 };
};

export interface CellMove {
  fromSheet: string;
  range: CellRange;
  toSheet: string;
  dRow: number;
  dCol: number;
}

/**
 * Cut and paste: a reference that lies wholly inside the moved cells follows
 * them. `home` is the formula's sheet before the move, `newHome` after it.
 */
export const moveRefs = (formula: string, home: string, newHome: string, move: CellMove): string =>
  mapRefs(formula, (ref) => {
    const sheet = ref.sheet ?? home;
    const range = refRange(ref);
    const { range: from, dRow, dCol } = move;
    const follows =
      sameName(sheet, move.fromSheet) &&
      range.r1 >= from.r1 && range.r2 <= from.r2 && range.c1 >= from.c1 && range.c2 <= from.c2;
    if (follows) {
      const shift = (c: RefCorner): RefCorner => ({ ...c, row: c.row! + dRow, col: c.col! + dCol });
      const keepsPrefix = ref.sheet !== undefined && sameName(move.fromSheet, move.toSheet);
      return {
        sheet: keepsPrefix ? ref.sheet : sameName(move.toSheet, newHome) ? undefined : move.toSheet,
        a: shift(ref.a),
        ...(ref.b ? { b: shift(ref.b) } : {}),
      };
    }
    // A formula carried to another sheet must still read the sheet it came from.
    return ref.sheet === undefined && !sameName(home, newHome) ? { sheet: home, a: ref.a, b: ref.b } : null;
  });

export const renameSheetInFormula = (formula: string, from: string, to: string): string =>
  mapRefs(formula, (ref) =>
    ref.sheet !== undefined && sameName(ref.sheet, from) ? { sheet: to, a: ref.a, b: ref.b } : null,
  );

export const deleteSheetInFormula = (formula: string, name: string): string =>
  mapRefs(formula, (ref) => (ref.sheet !== undefined && sameName(ref.sheet, name) ? 'lost' : null));

/** Sheets writes references and function names in capitals when a formula is entered. */
export const normalizeFormula = (formula: string): string => {
  let out = '';
  let last = 0;
  for (const token of tokenize(formula)) {
    const next = token.ref
      ? refText(token.ref)
      : token.type === 'function' || token.type === 'boolean'
        ? token.text.toUpperCase()
        : token.text;
    out += formula.slice(last, token.start) + next;
    last = token.end;
  }
  return out + formula.slice(last);
};

/** References as offsets from the formula's own cell, the form Sheets puts on the clipboard. */
export const toR1C1 = (formula: string, row: number, col: number): string => {
  const part = (letter: string, position: number | null, absolute: boolean, home: number): string =>
    position === null ? '' : absolute ? `${letter}${position + 1}` : `${letter}[${position - home}]`;
  const corner = (c: RefCorner): string => part('R', c.row, c.absRow, row) + part('C', c.col, c.absCol, col);
  let out = '';
  let last = 0;
  for (const { ref } of tokenize(formula)) {
    if (!ref) continue;
    const sheet = ref.sheet === undefined ? '' : `${quoteSheetName(ref.sheet)}!`;
    out += formula.slice(last, ref.start) + sheet + corner(ref.a) + (ref.b ? `:${corner(ref.b)}` : '');
    last = ref.end;
  }
  return out + formula.slice(last);
};

const R1C1 = /"(?:[^"]|"")*"|'(?:[^']|'')*'|(?<![\w.])(?:R(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?|R(\[-?\d+\]|\d+)|C(\[-?\d+\]|\d+))(?![\w.(])/g;

export const fromR1C1 = (formula: string, row: number, col: number): string => {
  const read = (part: string | undefined, home: number): { at: number; abs: boolean } =>
    part === undefined ? { at: home, abs: false } : part.startsWith('[') ? { at: home + Number(part.slice(1, -1)), abs: false } : { at: Number(part) - 1, abs: true };
  return formula.replace(R1C1, (match, r?: string, c?: string, rowOnly?: string, colOnly?: string) => {
    if (match.startsWith('"') || match.startsWith("'")) return match;
    const rowPart = colOnly === undefined ? read(r ?? rowOnly, row) : null;
    const colPart = rowOnly === undefined ? read(c ?? colOnly, col) : null;
    if ((rowPart?.at ?? 0) < 0 || (colPart?.at ?? 0) < 0) return '#REF!';
    return cornerText({ row: rowPart?.at ?? null, col: colPart?.at ?? null, absRow: rowPart?.abs ?? false, absCol: colPart?.abs ?? false });
  });
};
