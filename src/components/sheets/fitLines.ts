/** Measuring text, and sizing columns and rows to what is in them. */
import { cellKey } from '../../lib/sheets/address';
import { displayText } from '../../lib/sheets/display';
import { COL_WIDTH } from '../../lib/sheets/layout';
import type { Measure } from '../../lib/sheets/layout';
import { mergeAt } from '../../lib/sheets/merges';
import type { Session } from '../../lib/sheets/session';
import { cssFont } from '../../lib/sheets/styles';
import { PART_SIZE } from './cellParts';
import { CELL_PADDING } from './gridPainter';

let context: CanvasRenderingContext2D | null = null;
let font = '';

export const measureText: Measure = (text, style) => {
  context ??= document.createElement('canvas').getContext('2d')!;
  const next = cssFont(style);
  if (next !== font) context.font = font = next;
  return context.measureText(text).width;
};

export const fitLines = (session: Session, axis: 'row' | 'col', indexes: number[]): void => {
  if (axis === 'row') {
    session.autoHeight(indexes);
    return;
  }
  const { sheet, engine } = session;
  session.resizeLines('col', indexes, (index) => {
    let size = 0;
    engine.eachValue(sheet.id, { r1: 0, c1: index, r2: sheet.rows - 1, c2: index }, (value, row, col) => {
      if (mergeAt(sheet.merges, row, col)) return;
      const cell = sheet.cells.get(cellKey(row, col));
      const style = cell?.style;
      const lines = displayText(value, style?.numberFormat).split('\n');
      const extra = cell?.rule || (sheet.filter?.range.r1 === row && col >= sheet.filter.range.c1 && col <= sheet.filter.range.c2) ? PART_SIZE + 2 : 0;
      size = Math.max(size, Math.max(...lines.map((line) => measureText(line, style))) + 2 * CELL_PADDING + 1 + extra);
    });
    return size || COL_WIDTH;
  });
};
