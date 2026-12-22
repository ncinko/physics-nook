/** Helpers for writing lessons: a sheet to start with, and doing a step. */
import { parseCellName, cellKey } from '../address.ts';
import { refRange } from '../rewrite.ts';
import { parseFormula } from '../parser.ts';
import type { CellRange } from '../address.ts';
import { selectRange } from '../selection.ts';
import type { Session } from '../session.ts';
import { createWorkbook, findSheet, setInput } from '../workbook.ts';
import type { Workbook } from '../workbook.ts';

/** Cells as they would be typed, by address. */
export type Entries = Record<string, string | number>;

interface Look {
  rows?: number;
  cols?: number;
  /** Rows of headings, from 1. */
  headings?: number[];
  /** Column widths in pixels, by letter. */
  widths?: Record<string, number>;
}

export const lessonWorkbook = (title: string, entries: Entries, { rows, cols, headings = [], widths = {} }: Look = {}): Workbook => {
  const workbook = createWorkbook(title);
  const [sheet] = workbook.sheets;
  sheet.rows = rows ?? sheet.rows;
  sheet.cols = cols ?? sheet.cols;
  for (const [address, input] of Object.entries(entries)) {
    const { row, col } = parseCellName(address)!;
    setInput(sheet, row, col, String(input));
  }
  for (const line of headings) {
    for (let col = 0; col < 8 && col < sheet.cols; col += 1) {
      const key = cellKey(line - 1, col);
      sheet.cells.set(key, { ...sheet.cells.get(key), style: { bold: true } });
    }
  }
  for (const [name, size] of Object.entries(widths)) sheet.colInfo.set(parseCellName(`${name}1`)!.col, { size });
  return workbook;
};

/** The sheet and cells of "C2:C6" or "Data!A1". Without a sheet it is the first, whatever its name is now. */
export const locate = (workbook: Workbook, text: string): { sheetId: string; range: CellRange } => {
  const { ast } = parseFormula(`=${text}`);
  if (ast.type !== 'ref') throw new Error(`Not cells: ${text}`);
  const sheet = ast.sheet === undefined ? workbook.sheets[0] : workbook.sheets.find(({ name }) => name.toLowerCase() === ast.sheet!.toLowerCase());
  // A sheet that was renamed or deleted: nothing in it is right any more.
  return { sheetId: sheet?.id ?? '', range: refRange(ast) };
};

export const pick = (session: Session, text: string): void => {
  const { sheetId, range } = locate(session.workbook, text);
  session.showSheet(findSheet(session.workbook, sheetId).id);
  session.select(selectRange(range));
};

/** Drags the fill handle of a cell down to a row, counted from 1. */
export const fillDown = (session: Session, from: string, lastRow: number): void => {
  pick(session, from);
  const { range } = locate(session.workbook, from);
  session.fill(range, { ...range, r2: lastRow - 1 });
};

/** Types into cells, as a person would. */
export const enter = (session: Session, entries: Entries): void => {
  session.transact('type', () => {
    for (const [address, input] of Object.entries(entries)) {
      pick(session, address);
      session.beginEdit(String(input));
      session.commitEdit();
    }
  });
};
