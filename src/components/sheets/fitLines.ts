/** Sizes columns and rows to what is in them. */
import { cellKey } from '../../lib/sheets/address';
import type { CellRange } from '../../lib/sheets/address';
import { COL_WIDTH, textHeight } from '../../lib/sheets/layout';
import { displayText } from '../../lib/sheets/display';
import type { Session } from '../../lib/sheets/session';
import { CELL_FONT, CELL_PADDING } from './gridPainter';

let context: CanvasRenderingContext2D | null = null;

export const fitLines = (session: Session, axis: 'row' | 'col', indexes: number[]): void => {
  context ??= document.createElement('canvas').getContext('2d');
  if (!context) return;
  const ctx = context;
  ctx.font = CELL_FONT;
  const { sheet, engine } = session;
  session.resizeLines(axis, indexes, (index) => {
    const range: CellRange = axis === 'row' ? { r1: index, c1: 0, r2: index, c2: sheet.cols - 1 } : { r1: 0, c1: index, r2: sheet.rows - 1, c2: index };
    let size = 0;
    engine.eachValue(sheet.id, range, (value, row, col) => {
      const lines = displayText(value, sheet.cells.get(cellKey(row, col))?.style?.numberFormat).split('\n');
      const needed = axis === 'row' ? textHeight(lines.length) : Math.max(...lines.map((line) => ctx.measureText(line).width)) + 2 * CELL_PADDING + 1;
      size = Math.max(size, needed);
    });
    return size || (axis === 'row' ? textHeight(1) : COL_WIDTH);
  });
};
