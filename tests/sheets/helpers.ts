import { parseCellName } from '../../src/lib/sheets/address.ts';
import { Engine } from '../../src/lib/sheets/engine.ts';
import type { EngineOptions } from '../../src/lib/sheets/engine.ts';
import { isError } from '../../src/lib/sheets/values.ts';
import type { Scalar } from '../../src/lib/sheets/values.ts';
import { createSheet, createWorkbook, cellFromInput, setInput } from '../../src/lib/sheets/workbook.ts';
import type { Cell, Workbook } from '../../src/lib/sheets/workbook.ts';

export type Cells = Record<string, number | string | boolean>;

/** 14 March 2024, 18:00, and "random" numbers that never change. */
export const FIXED: EngineOptions = { now: () => 45365.75, random: () => 0.25 };

/** Cells as typed. "Data!A1" puts one on another sheet, made when first used. */
export const workbookOf = (cells: Cells): Workbook => {
  const workbook = createWorkbook('Test');
  for (const [address, input] of Object.entries(cells)) {
    const [name, cell] = address.includes('!') ? address.split('!') : ['Sheet1', address];
    let sheet = workbook.sheets.find((candidate) => candidate.name === name);
    if (!sheet) workbook.sheets.push((sheet = createSheet(name.toLowerCase(), name)));
    const { row, col } = parseCellName(cell)!;
    setInput(sheet, row, col, String(input));
  }
  return workbook;
};

/** A workbook for comparing: undo may put cells back in another order, which means nothing. */
export const tidy = (workbook: Workbook): unknown => ({
  ...workbook,
  sheets: workbook.sheets.map((sheet) => ({
    ...sheet,
    ...Object.fromEntries((['cells', 'rowInfo', 'colInfo'] as const).map((key) => [key, [...sheet[key]].sort((a, b) => a[0] - b[0])])),
  })),
});

export const engineOf = (cells: Cells): Engine => new Engine(workbookOf(cells), FIXED);

export const plain = (value: Scalar): number | string | boolean | null => (isError(value) ? value.code : value);

export const at = (engine: Engine, address: string, sheetId = 's1'): number | string | boolean | null => {
  const { row, col } = parseCellName(address)!;
  return plain(engine.value(sheetId, row, col));
};

export const typed = (address: string, text: string, sheetId = 's1') => {
  const { row, col } = parseCellName(address)!;
  return { type: 'setCells' as const, sheetId, cells: [{ row, col, cell: cellFromInput(text) as Cell | null }] };
};
