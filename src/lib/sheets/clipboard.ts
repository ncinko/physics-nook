/**
 * Copying to and from other spreadsheets. Google Sheets and Excel put an HTML
 * table and tab-separated text on the clipboard. Sheets also adds the exact
 * value and formula of each cell as attributes, which we read and write.
 */
import { cellKey } from './address.ts';
import type { CellRange } from './address.ts';
import { displayText } from './display.ts';
import type { Engine } from './engine.ts';
import { fromR1C1, toR1C1 } from './rewrite.ts';
import { isError } from './values.ts';
import type { Scalar } from './values.ts';
import { cellFromInput, findSheet } from './workbook.ts';
import type { Cell } from './workbook.ts';

/** What was copied inside this app, kept as it was at that moment. */
export interface Clip {
  id: string;
  sheetId: string;
  range: CellRange;
  cut: boolean;
  cells: (Cell | null)[][];
  values: Scalar[][];
  /** The tab-separated text that went on the clipboard with it. */
  text: string;
}

export const toTsv = (rows: readonly (readonly string[])[]): string =>
  rows.map((row) => row.map((text) => (/[\t\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)).join('\t')).join('\n');

/** Reads tab-separated text. Quotes count only when they wrap a cell that needs them. */
export const parseTsv = (input: string): string[][] => {
  const text = input.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const rows: string[][] = [[]];
  let at = 0;
  for (;;) {
    let field: string | null = null;
    if (text[at] === '"') {
      const match = /"((?:[^"]|"")*)"(?=[\t\n]|$)/y;
      match.lastIndex = at;
      const quoted = match.exec(text);
      if (quoted && /[\t\n]|""/.test(quoted[1])) {
        field = quoted[1].replace(/""/g, '"');
        at += quoted[0].length;
      }
    }
    if (field === null) {
      const end = text.slice(at).search(/[\t\n]/);
      field = end < 0 ? text.slice(at) : text.slice(at, at + end);
      at += field.length;
    }
    rows[rows.length - 1].push(field);
    if (at >= text.length) return rows;
    if (text[at] === '\n') rows.push([]);
    at += 1;
  }
};

export const copyCells = (engine: Engine, sheetId: string, range: CellRange, cut: boolean, id: string): Clip => {
  const sheet = findSheet(engine.workbook, sheetId);
  const cells: (Cell | null)[][] = [];
  const values: Scalar[][] = [];
  const texts: string[][] = [];
  for (let row = range.r1; row <= range.r2; row += 1) {
    const line: (Cell | null)[] = [];
    const lineValues: Scalar[] = [];
    for (let col = range.c1; col <= range.c2; col += 1) {
      line.push(sheet.cells.get(cellKey(row, col)) ?? null);
      lineValues.push(engine.value(sheetId, row, col));
    }
    cells.push(line);
    values.push(lineValues);
    texts.push(line.map((cell, i) => displayText(lineValues[i], cell?.style?.numberFormat)));
  }
  return { id, sheetId, range, cut, cells, values, text: toTsv(texts) };
};

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br>');

const sheetsValue = (value: Scalar): string | null =>
  typeof value === 'number' ? JSON.stringify({ 1: 3, 3: value })
  : typeof value === 'string' ? JSON.stringify({ 1: 2, 2: value })
  : typeof value === 'boolean' ? JSON.stringify({ 1: 4, 4: value ? 1 : 0 })
  : null;

export const clipHtml = (clip: Clip): string => {
  const rows = clip.cells.map((line, r) => {
    const cells = line.map((cell, c) => {
      const value = clip.values[r][c];
      const format = cell?.style?.numberFormat;
      const attributes = [
        ['data-sheets-value', sheetsValue(value)],
        ['data-sheets-formula', cell?.f === undefined ? null : toR1C1(cell.f, clip.range.r1 + r, clip.range.c1 + c)],
        ['data-sheets-numberformat', format ? JSON.stringify({ 1: 2, 2: format }) : null],
      ].flatMap(([name, text]) => (text ? [` ${name}="${escapeHtml(text)}"`] : []));
      return `<td${attributes.join('')}>${escapeHtml(displayText(value, format))}</td>`;
    });
    return `<tr>${cells.join('')}</tr>`;
  });
  return `<google-sheets-html-origin><table data-nook-clip="${clip.id}"><tbody>${rows.join('')}</tbody></table></google-sheets-html-origin>`;
};

/** One cell of an HTML table, read by the browser. See `readHtmlTable` in the component folder. */
export interface HtmlCell {
  text: string;
  colSpan: number;
  rowSpan: number;
  /** data-sheets-value */
  value?: string;
  /** data-sheets-formula, in R1C1 form */
  formula?: string;
  /** data-sheets-numberformat */
  format?: string;
  /** x:num, from Excel */
  excelNumber?: string;
}

/** A cell from another program. Formulas stay relative until we know where they land. */
export interface PastedCell {
  cell: Cell | null;
  formula?: string;
}

export const pastedFromText = (rows: readonly (readonly string[])[]): PastedCell[][] =>
  rows.map((row) => row.map((text) => ({ cell: cellFromInput(text) })));

const readJson = (text: string | undefined): Record<string, unknown> | null => {
  try {
    return text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const readHtmlCell = (source: HtmlCell): PastedCell => {
  const typed = cellFromInput(source.text);
  const value = readJson(source.value);
  const pattern = readJson(source.format)?.[2];
  const numberFormat = typeof pattern === 'string' && pattern ? pattern : typed?.style?.numberFormat;
  const style = numberFormat ? { style: { numberFormat } } : {};
  if (source.formula?.startsWith('=')) return { cell: { ...style }, formula: source.formula };
  if (value) {
    if (value[1] === 3 && typeof value[3] === 'number') return { cell: { v: value[3], ...style } };
    if (value[1] === 2 && typeof value[2] === 'string') return { cell: { v: value[2], ...style } };
    if (value[1] === 4) return { cell: { v: value[4] === 1, ...style } };
  }
  const exact = source.excelNumber ? Number(source.excelNumber) : NaN;
  if (Number.isFinite(exact)) return { cell: { v: exact, ...style } };
  return { cell: typed };
};

/** Spreads out merged cells, so every column lines up. */
export const pastedFromHtml = (rows: readonly (readonly HtmlCell[])[]): PastedCell[][] => {
  const grid: PastedCell[][] = rows.map(() => []);
  rows.forEach((row, r) => {
    let c = 0;
    for (const source of row) {
      while (grid[r][c]) c += 1;
      const read = readHtmlCell(source);
      for (let dr = 0; dr < Math.min(source.rowSpan, rows.length - r); dr += 1) {
        for (let dc = 0; dc < source.colSpan; dc += 1) grid[r + dr][c + dc] = dr || dc ? { cell: null } : read;
      }
      c += source.colSpan;
    }
  });
  const width = Math.max(...grid.map((row) => row.length));
  return grid.map((row) => Array.from({ length: width }, (_, c) => row[c] ?? { cell: null }));
};

export const placePasted = (pasted: PastedCell, row: number, col: number): Cell | null =>
  pasted.formula ? { ...pasted.cell, f: fromR1C1(pasted.formula, row, col) } : pasted.cell;

/** A result as a fixed value. An error has no typed form, so it becomes text. */
export const valueCell = (value: Scalar): Cell | null => {
  const v = isError(value) ? value.code : value;
  return v === null ? null : { v };
};
