/** Files in and out: CSV and TSV import, CSV download, and printing. */
import { cellKey, colName } from '../../lib/sheets/address';
import type { CellRange } from '../../lib/sheets/address';
import { styleToCss } from '../../lib/sheets/clipboard';
import type { Command } from '../../lib/sheets/commands';
import { parseCsv, toCsv } from '../../lib/sheets/csv';
import { defaultAlign } from '../../lib/sheets/display';
import { mergeAt } from '../../lib/sheets/merges';
import type { Session } from '../../lib/sheets/session';
import { chartPlace } from '../../lib/sheets/chartActions';
import { chartSvg } from './chartPicture';
import { patchStyle } from '../../lib/sheets/styles';
import { MAX_SHEET_COLS, MAX_SHEET_ROWS, cellFromInput, createSheet, createWorkbook } from '../../lib/sheets/workbook';
import type { Cell, Sheet, Workbook } from '../../lib/sheets/workbook';

/** Text files from Excel may be UTF-16 or use the old Windows letters. */
const readText = async (file: File): Promise<string> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
};

export interface ImportFile {
  name: string;
  rows: string[][];
}

/** Reads a chosen file. Throws an `Error` whose message can be shown. */
export const readImport = async (file: File): Promise<ImportFile> => {
  if (file.size > 30_000_000) throw new Error('This file is too large. Choose one under 30 MB.');
  const text = await readText(file);
  if (text.includes('\u0000') || /^PK\u0003\u0004/.test(text)) throw new Error('This is not a CSV or TSV file. In Excel, use Save As and choose CSV.');
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('This file is empty.');
  const cols = rows.reduce((most, row) => Math.max(most, row.length), 0);
  if (rows.length > MAX_SHEET_ROWS || cols > MAX_SHEET_COLS) {
    throw new Error(`This file has ${rows.length.toLocaleString('en-US')} rows and ${cols} columns. A sheet can have ${MAX_SHEET_ROWS.toLocaleString('en-US')} rows and ${MAX_SHEET_COLS} columns.`);
  }
  return { name: file.name.replace(/\.[^.]+$/, ''), rows };
};

const fillSheet = (sheet: Sheet, rows: readonly string[][], convert: boolean): Sheet => {
  rows.forEach((row, r) => row.forEach((text, c) => {
    // Text from a file never starts a formula by surprise.
    const read = text === '' ? null : convert ? cellFromInput(text) : { v: text };
    const cell: Cell | null = read?.f === undefined ? read : { v: text };
    if (cell) sheet.cells.set(cellKey(r, c), cell);
  }));
  sheet.rows = Math.max(sheet.rows, rows.length);
  sheet.cols = Math.max(sheet.cols, ...rows.map((row) => row.length));
  return sheet;
};

/** Sheet names must differ and stay short. */
const nameFor = (session: Session, name: string): string => {
  const base = name.trim().slice(0, 90) || 'Imported';
  const taken = new Set(session.workbook.sheets.map((sheet) => sheet.name.toLowerCase()));
  let free = base;
  for (let n = 2; taken.has(free.toLowerCase()); n += 1) free = `${base} (${n})`;
  return free;
};

export const importAsWorkbook = (file: ImportFile, convert: boolean): Workbook => {
  const workbook = createWorkbook(file.name);
  fillSheet(workbook.sheets[0], file.rows, convert);
  return workbook;
};

export const importAsSheet = (session: Session, file: ImportFile, convert: boolean): void => {
  const sheet = fillSheet(createSheet(session.newSheetId(), nameFor(session, file.name)), file.rows, convert);
  session.run('import', { type: 'addSheet', sheet, index: session.workbook.sheets.length }, undefined, sheet.id);
};

export const importOverSheet = (session: Session, file: ImportFile, convert: boolean): void => {
  const { sheet } = session;
  const source = fillSheet(createSheet(sheet.id, sheet.name), file.rows, convert);
  const cells = new Map([...sheet.cells.keys()].map((key): [number, Cell | null] => [key, null]));
  source.cells.forEach((cell, key) => cells.set(key, cell));
  const width = cellKey(1, 0);
  const commands: Command[] = [
    ...(source.rows > sheet.rows ? [{ type: 'insertRows', sheetId: sheet.id, at: sheet.rows, count: source.rows - sheet.rows } as const] : []),
    ...(source.cols > sheet.cols ? [{ type: 'insertCols', sheetId: sheet.id, at: sheet.cols, count: source.cols - sheet.cols } as const] : []),
    { type: 'setLines', sheetId: sheet.id, axis: 'row', lines: [...sheet.rowInfo.keys()].map((index) => ({ index, info: null })) },
    { type: 'setFeatures', sheetId: sheet.id, features: { merges: [], formats: [], banding: [], filter: null } },
    { type: 'setCells', sheetId: sheet.id, cells: [...cells].map(([key, cell]) => ({ row: Math.floor(key / width), col: key % width, cell })) },
  ];
  session.run('import', { type: 'batch', commands });
};

// --- Out ------------------------------------------------------------------------------------

export const saveBlob = (name: string, blob: Blob): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name.replace(/[\\/:*?"<>|]+/g, '-');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

/** The active sheet as it is shown, like Google Sheets. */
export const downloadCsv = (session: Session): void => {
  const { sheet, engine, workbook } = session;
  const { rows, cols } = engine.usedSize(sheet.id);
  const text = toCsv(Array.from({ length: rows }, (_, row) => Array.from({ length: cols }, (_, col) => session.shownAt(row, col))));
  // The mark at the start makes Excel read letters such as ° and µ correctly.
  saveBlob(`${workbook.title} - ${sheet.name}.csv`, new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }));
};

export interface PrintOptions {
  range: CellRange;
  landscape: boolean;
  gridlines: boolean;
  headings: boolean;
}

const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

/** The cells as a web page of their own, which the browser prints or saves as a PDF. */
const printPage = (session: Session, { range, landscape, gridlines, headings }: PrintOptions): string => {
  const { sheet, engine, shape, workbook } = session;
  const rows = Array.from({ length: range.r2 - range.r1 + 1 }, (_, i) => range.r1 + i).filter((row) => shape.rows.size(row) > 0);
  const cols = Array.from({ length: range.c2 - range.c1 + 1 }, (_, i) => range.c1 + i).filter((col) => shape.cols.size(col) > 0);
  const width = cols.reduce((sum, col) => sum + shape.cols.size(col), headings ? 40 : 0);
  // Wide tables shrink to fit across the page, down to a size that can still be read.
  const scale = Math.max(0.4, Math.min(1, (landscape ? 960 : 690) / width));
  const line = (row: number): string => {
    const cells = cols.map((col) => {
      const merge = mergeAt(sheet.merges, row, col);
      if (merge && (rows.find((r) => r >= merge.r1) !== row || cols.find((c) => c >= merge.c1) !== col)) return '';
      const [r, c] = merge ? [merge.r1, merge.c1] : [row, col];
      const cell = sheet.cells.get(cellKey(r, c));
      const value = engine.value(sheet.id, r, c);
      const style = patchStyle(cell?.style, session.conditionalStyle(r, c) ?? {});
      const spans = merge ? ` colspan="${cols.filter((x) => x >= merge.c1 && x <= merge.c2).length}" rowspan="${rows.filter((y) => y >= merge.r1 && y <= merge.r2).length}"` : '';
      const text = cell?.rule?.type === 'checkbox' ? (value === true ? '☑' : '☐') : escapeHtml(session.shownAt(r, c)).replace(/\n/g, '<br>');
      return `<td${spans} style="text-align:${defaultAlign(value)};${escapeHtml(styleToCss(style))}">${text}</td>`;
    });
    return `<tr style="height:${shape.rows.size(row)}px">${headings ? `<th>${row + 1}</th>` : ''}${cells.join('')}</tr>`;
  };
  // Charts lie over the cells, as on screen.
  const { x: left, y: above } = { x: shape.cols.offset(range.c1), y: shape.rows.offset(range.r1) };
  const right = shape.cols.offset(range.c2) + shape.cols.size(range.c2);
  const below = shape.rows.offset(range.r2) + shape.rows.size(range.r2);
  const charts = sheet.charts.map((chart) => {
    const { x, y } = chartPlace(session, chart);
    if (x >= right || y >= below || x + chart.width <= left || y + chart.height <= above) return '';
    return `<div style="left:${x - left + (headings ? 40 : 0)}px;top:${y - above + (headings ? 22 : 0)}px">${chartSvg(session, chart)}</div>`;
  });
  const top = rows.filter((row) => row < sheet.frozenRows);
  const names = headings ? `<tr><th></th>${cols.map((col) => `<th>${colName(col)}</th>`).join('')}</tr>` : '';
  return `<!doctype html><meta charset="utf-8"><title>${escapeHtml(`${workbook.title} - ${sheet.name}`)}</title><style>
@page { size: ${landscape ? 'landscape' : 'portrait'}; margin: 14mm; }
body { margin: 0; font: 13px/1.3 Arial, "Liberation Sans", sans-serif; color: #000; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
main { position: relative; zoom: ${scale}; }
main > div { position: absolute; break-inside: avoid; border: 1px solid #ccc; }
svg { display: block; }
table { width: ${width}px; table-layout: fixed; border-collapse: collapse; }
td, th { box-sizing: border-box; overflow: hidden; padding: 1px 4px; vertical-align: bottom; white-space: pre; ${gridlines ? 'border: 1px solid #ccc;' : ''} }
th { font-weight: 400; color: #555; background: #f3f3f3; text-align: center; }
tr { break-inside: avoid; }
</style><main><table><colgroup>${headings ? '<col style="width:40px">' : ''}${cols.map((col) => `<col style="width:${shape.cols.size(col)}px">`).join('')}</colgroup>
<thead>${names}${top.map(line).join('')}</thead><tbody>${rows.filter((row) => row >= sheet.frozenRows).map(line).join('')}</tbody></table>${charts.join('')}</main>`;
};

export const printCells = (session: Session, options: PrintOptions): void => {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  frame.srcdoc = printPage(session, options);
  frame.onload = () => {
    const page = frame.contentWindow!;
    page.onafterprint = () => setTimeout(() => frame.remove(), 1000);
    page.focus();
    page.print();
  };
  document.body.append(frame);
};
