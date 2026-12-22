/** The things in a cell that can be clicked: checkboxes, and the buttons of lists and filters. */
import { cellKey, contains } from '../../lib/sheets/address';
import { mergeAt } from '../../lib/sheets/merges';
import type { GridGeometry, Rect } from './gridGeometry';

export const PART_SIZE = 16;

export interface CellPart {
  kind: 'filter' | 'checkbox' | 'list';
  row: number;
  col: number;
  rect: Rect;
}

export const partOf = (geometry: GridGeometry, row: number, col: number): CellPart | null => {
  const { sheet, engine } = geometry.session;
  const merge = mergeAt(sheet.merges, row, col);
  if (merge) [row, col] = [merge.r1, merge.c1];
  const cell = sheet.cells.get(cellKey(row, col));
  const isFilter = sheet.filter !== null && row === sheet.filter.range.r1 && contains(sheet.filter.range, row, col);
  const rule = cell?.rule?.type;
  if (!isFilter && rule === undefined) return null;
  const box = merge ? geometry.rangeRect(merge) : geometry.cellRect(row, col);
  if (box.width < PART_SIZE + 4) return null;
  const size = PART_SIZE;
  const { align, valign } = cell?.style ?? {};
  const y = valign === 'top' ? box.y + 2 : valign === 'middle' ? box.y + (box.height - size) / 2 : box.y + box.height - size - 3;
  if (isFilter) return { kind: 'filter', row, col, rect: { x: box.x + box.width - size - 2, y, width: size, height: size } };
  if (rule === 'checkbox') {
    if (typeof engine.value(sheet.id, row, col) !== 'boolean') return null;
    const x = align === 'left' ? box.x + 3 : align === 'right' ? box.x + box.width - size - 3 : box.x + (box.width - size) / 2;
    return { kind: 'checkbox', row, col, rect: { x, y, width: size, height: size } };
  }
  return rule === 'list' || rule === 'range' ? { kind: 'list', row, col, rect: { x: box.x + box.width - size - 2, y, width: size, height: size } } : null;
};
