/** Turns columns of readings from another tool into a workbook. DOM-free. */
import { cellKey } from './address.ts';
import { COL_WIDTH } from './layout.ts';
import { MAX_SHEET_COLS, MAX_SHEET_ROWS, createSheet, createWorkbook } from './workbook.ts';
import type { Workbook } from './workbook.ts';

export interface DataColumn {
  heading: string;
  /** Kept at full precision. One that is not a number is a missing reading, and leaves a blank cell. */
  values: readonly number[];
  /** Decimal places shown. */
  decimals: number;
}

export interface DataTable {
  title: string;
  columns: readonly DataColumn[];
}

/** Room for the bold heading, at about 8 pixels a letter. */
const widthFor = (heading: string): number => heading.length * 8 + 16;

const heightOf = ({ columns }: DataTable): number =>
  columns.reduce((most, { values }) => Math.max(most, values.length), 0);

/** Why a table cannot become a sheet, or null when it can. */
export const tableProblem = (table: DataTable): string | null => {
  const height = heightOf(table);
  if (height === 0) return 'There are no readings to open.';
  return height + 1 > MAX_SHEET_ROWS || table.columns.length > MAX_SHEET_COLS
    ? 'This is too much data for one sheet. Select a shorter interval.'
    : null;
};

export const tableWorkbook = (table: DataTable): Workbook => {
  const { title, columns } = table;
  const height = heightOf(table);
  const workbook = createWorkbook(title);
  const [{ id, name, rows, cols }] = workbook.sheets;
  const sheet = createSheet(id, name, Math.max(rows, height + 1), Math.max(cols, columns.length));
  workbook.sheets = [sheet];
  columns.forEach(({ heading, values, decimals }, col) => {
    sheet.cells.set(cellKey(0, col), { v: heading, style: { bold: true } });
    const style = { numberFormat: decimals > 0 ? `0.${'0'.repeat(decimals)}` : '0' };
    values.forEach((v, index) => {
      if (Number.isFinite(v)) sheet.cells.set(cellKey(index + 1, col), { v, style });
    });
    const size = widthFor(heading);
    if (size > COL_WIDTH) sheet.colInfo.set(col, { size });
  });
  return workbook;
};
