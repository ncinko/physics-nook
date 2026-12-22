/**
 * Cell addresses. Rows and columns are zero-based everywhere in the code; only
 * text that a person reads or types ("B3") is one-based.
 */

/** Hard limits. The dependency index relies on both being powers of two. */
export const MAX_ROWS = 2 ** 20;
export const MAX_COLS = 2 ** 15;

export interface CellPos {
  row: number;
  col: number;
}

export interface CellRange {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

/** One number per cell, usable as a Map key. */
export const cellKey = (row: number, col: number): number => row * MAX_COLS + col;
export const keyRow = (key: number): number => Math.floor(key / MAX_COLS);
export const keyCol = (key: number): number => key % MAX_COLS;

export const colName = (col: number): string => {
  let name = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
};

export const colIndex = (name: string): number => {
  let n = 0;
  for (const letter of name.toUpperCase()) n = n * 26 + letter.charCodeAt(0) - 64;
  return n - 1;
};

export const cellName = (row: number, col: number): string => `${colName(col)}${row + 1}`;

export const rangeName = (range: CellRange): string => {
  const start = cellName(range.r1, range.c1);
  return range.r1 === range.r2 && range.c1 === range.c2
    ? start
    : `${start}:${cellName(range.r2, range.c2)}`;
};

/** "B3" to a position, or null when the text is not a single cell address. */
export const parseCellName = (text: string): CellPos | null => {
  const match = /^\$?([A-Za-z]{1,3})\$?([1-9]\d*)$/.exec(text.trim());
  if (!match) return null;
  const row = Number(match[2]) - 1;
  const col = colIndex(match[1]);
  return row < MAX_ROWS && col < MAX_COLS ? { row, col } : null;
};

/** Sheet names need quotes in a formula unless they are plain words. */
export const quoteSheetName = (name: string): string =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !/^([A-Za-z]{1,3}\d+|true|false)$/i.test(name)
    ? name
    : `'${name.replace(/'/g, "''")}'`;

export const contains = (range: CellRange, row: number, col: number): boolean =>
  row >= range.r1 && row <= range.r2 && col >= range.c1 && col <= range.c2;

export const intersects = (a: CellRange, b: CellRange): boolean =>
  a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;
