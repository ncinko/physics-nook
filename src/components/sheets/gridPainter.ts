/** Draws the grid. Only what is on screen is visited, however large the sheet. */
import { cellKey, colName } from '../../lib/sheets/address';
import type { CellRange } from '../../lib/sheets/address';
import { defaultAlign, displayText } from '../../lib/sheets/display';
import { HEADER_HEIGHT, HEADER_WIDTH, LINE_HEIGHT } from '../../lib/sheets/layout';
import { formatNumber } from '../../lib/sheets/numberFormat';
import { lastRange } from '../../lib/sheets/selection';
import { isError } from '../../lib/sheets/values';
import type { GridGeometry, Rect } from './gridGeometry';

export const CELL_FONT = '13px Arial, "Liberation Sans", sans-serif';
export const CELL_PADDING = 4;

export interface GridTheme {
  cell: string;
  text: string;
  line: string;
  header: string;
  headerText: string;
  headerActive: string;
  headerSelected: string;
  headerSelectedText: string;
  frozen: string;
  accent: string;
  selection: string;
  error: string;
  handle: string;
  ui: string;
  refs: string[];
}

export const REF_COLORS = 7;

export const readTheme = (element: Element): GridTheme => {
  const style = getComputedStyle(element);
  const read = (name: string): string => style.getPropertyValue(`--ns-${name}`).trim();
  return {
    cell: read('cell'),
    text: read('text'),
    line: read('line'),
    header: read('header'),
    headerText: read('header-text'),
    headerActive: read('header-active'),
    headerSelected: read('header-selected'),
    headerSelectedText: read('header-selected-text'),
    frozen: read('frozen'),
    accent: read('accent'),
    selection: read('selection'),
    error: read('error'),
    handle: read('cell'),
    ui: `12px ${style.fontFamily}`,
    refs: Array.from({ length: REF_COLORS }, (_, i) => read(`ref-${i}`)),
  };
};

/** Things drawn over the cells while something is being dragged or chosen. */
export interface Overlay {
  outlines: { range: CellRange; color: number }[];
  /** Cells marked for copying. */
  clip: CellRange | null;
  /** Where a fill or a move would land. */
  target: CellRange | null;
  /** A dragged header: the boundary it would drop at. */
  drop: { axis: 'row' | 'col'; line: number } | null;
  /** A line being resized: its new far edge on screen. */
  resize: { axis: 'row' | 'col'; at: number } | null;
}

const lines = (from: number, to: number, size: (i: number) => number): number[] => {
  const out: number[] = [];
  for (let i = from; i <= to; i += 1) if (size(i) > 0) out.push(i);
  return out;
};

/** A number short enough for its column, or # marks when none is. */
const fitNumber = (ctx: CanvasRenderingContext2D, value: number, text: string, hasFormat: boolean, room: number): string => {
  if (ctx.measureText(text).width <= room) return text;
  if (!hasFormat) {
    const whole = String(Math.trunc(Math.abs(value))).length;
    const candidates = Math.abs(value) < 1e15 && Math.abs(value) >= 1e-4
      ? Array.from({ length: 10 }, (_, i) => 9 - i).filter((d) => d + whole < text.length).map((d) => formatNumber(value, d ? `0.${'#'.repeat(d)}` : '0'))
      : [];
    for (const digits of [5, 4, 3, 2, 1, 0]) candidates.push(formatNumber(value, digits ? `0.${'0'.repeat(digits)}E+00` : '0E+00'));
    // A shorter form must not turn a small number into 0.
    const fits = candidates.find((candidate) => ctx.measureText(candidate).width <= room && (value === 0 || !/^-?0?\.?0*$/.test(candidate)));
    if (fits) return fits.replace(/\.$/, '');
  }
  return '#'.repeat(Math.max(1, Math.floor(room / ctx.measureText('#').width)));
};

export const paintGrid = (ctx: CanvasRenderingContext2D, geometry: GridGeometry, theme: GridTheme, overlay: Overlay, ratio: number): void => {
  const { session, width, height, rows, cols } = geometry;
  const { sheet, selection, engine } = session;
  const editing = session.edit?.sheetId === sheet.id ? session.edit : null;
  const colSize = (col: number): number => cols.size(col);
  const rowSize = (row: number): number => rows.size(row);
  const splitX = HEADER_WIDTH + geometry.frozenWidth;
  const splitY = HEADER_HEIGHT + geometry.frozenHeight;
  const gridRight = Math.min(width, geometry.colX(sheet.cols - 1) + colSize(sheet.cols - 1));
  const gridBottom = Math.min(height, geometry.rowY(sheet.rows - 1) + rowSize(sheet.rows - 1));

  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = theme.header;
  ctx.fillRect(0, 0, width, height);

  const colParts = [
    { from: 0, to: sheet.frozenCols - 1, x0: HEADER_WIDTH, x1: Math.min(splitX, width) },
    { from: Math.max(sheet.frozenCols, cols.at(geometry.frozenWidth + geometry.scrollX)), to: cols.at(width - HEADER_WIDTH + geometry.scrollX), x0: splitX, x1: width },
  ].filter((part) => part.to >= part.from && part.x1 > part.x0);
  const rowParts = [
    { from: 0, to: sheet.frozenRows - 1, y0: HEADER_HEIGHT, y1: Math.min(splitY, height) },
    { from: Math.max(sheet.frozenRows, rows.at(geometry.frozenHeight + geometry.scrollY)), to: rows.at(height - HEADER_HEIGHT + geometry.scrollY), y0: splitY, y1: height },
  ].filter((part) => part.to >= part.from && part.y1 > part.y0);

  const clipTo = (rect: Rect, draw: () => void): void => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    draw();
    ctx.restore();
  };

  /** Draws one cell. Text runs over empty cells to its right; `limit` is where it must stop. */
  const drawCell = (row: number, col: number, limit: number): void => {
    const value = engine.value(sheet.id, row, col);
    if (value === null || (editing?.row === row && editing.col === col)) return;
    const { x, y, width: w, height: h } = geometry.cellRect(row, col);
    const format = sheet.cells.get(cellKey(row, col))?.style?.numberFormat;
    const align = defaultAlign(value);
    let text = displayText(value, format);
    if (typeof value === 'number') text = fitNumber(ctx, value, text, format !== undefined, w - 2 * CELL_PADDING + 2);
    const parts = text.includes('\n') ? text.split('\n') : [text];
    let right = x + w;
    if (align === 'left') {
      const needed = x + CELL_PADDING + Math.max(...parts.map((part) => ctx.measureText(part).width));
      for (let next = col + 1; right < needed && right < limit && next < sheet.cols && engine.value(sheet.id, row, next) === null; next += 1) {
        if (editing?.row === row && editing.col === next) break;
        right += colSize(next);
      }
      // Hide the grid lines the text runs across.
      if (right > x + w) {
        ctx.fillStyle = theme.cell;
        const end = Math.min(right, needed + 2);
        for (let next = col, edge = x + w; edge < end; next += 1, edge += colSize(next)) if (colSize(next)) ctx.fillRect(edge - 1, y, 1, h - 1);
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, right - x - 1, h - 1);
    ctx.clip();
    ctx.fillStyle = isError(value) ? theme.error : theme.text;
    ctx.textAlign = align;
    const at = align === 'left' ? x + CELL_PADDING - 1 : align === 'right' ? x + w - CELL_PADDING : x + w / 2;
    parts.forEach((part, i) => ctx.fillText(part, at, y + h - 5 - (parts.length - 1 - i) * LINE_HEIGHT));
    ctx.restore();
    if (isError(value) && w > 8) {
      ctx.fillStyle = theme.error;
      ctx.beginPath();
      ctx.moveTo(x + w - 7, y);
      ctx.lineTo(x + w - 1, y);
      ctx.lineTo(x + w - 1, y + 6);
      ctx.fill();
    }
  };

  /** Draws the outline of a range inside the current pane. */
  const outline = (range: CellRange, color: string, thickness: number, dash: number[] = []): void => {
    const rect = geometry.rangeRect(range);
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.setLineDash(dash);
    // Long sides are cut to the screen: drawing dashes over a million pixels is slow.
    const top = Math.max(rect.y, -20);
    const left = Math.max(rect.x, -20);
    ctx.strokeRect(left - 0.5, top - 0.5, Math.min(rect.x + rect.width, width + 20) - left, Math.min(rect.y + rect.height, height + 20) - top);
    ctx.setLineDash([]);
  };

  const range = lastRange(selection);
  const isPicking = session.edit !== null && editing === null;
  for (const rowPart of rowParts) {
    for (const colPart of colParts) {
      const pane = { x: colPart.x0, y: rowPart.y0, width: colPart.x1 - colPart.x0, height: rowPart.y1 - rowPart.y0 };
      const shownRows = lines(rowPart.from, rowPart.to, rowSize);
      const shownCols = lines(colPart.from, colPart.to, colSize);
      clipTo(pane, () => {
        ctx.fillStyle = theme.cell;
        ctx.fillRect(pane.x, pane.y, Math.min(gridRight, colPart.x1) - pane.x, Math.min(gridBottom, rowPart.y1) - pane.y);
        ctx.fillStyle = theme.line;
        for (const col of shownCols) ctx.fillRect(geometry.colX(col) + colSize(col) - 1, pane.y, 1, Math.min(gridBottom, rowPart.y1) - pane.y);
        for (const row of shownRows) ctx.fillRect(pane.x, geometry.rowY(row) + rowSize(row) - 1, Math.min(gridRight, colPart.x1) - pane.x, 1);

        ctx.font = CELL_FONT;
        ctx.textBaseline = 'alphabetic';
        for (const row of shownRows) {
          // Text that starts to the left of the screen may still reach into it.
          for (let col = colPart.from - 1, tries = 0; col >= 0 && tries < 40 && engine.value(sheet.id, row, colPart.from) === null; col -= 1, tries += 1) {
            if (engine.value(sheet.id, row, col) === null) continue;
            drawCell(row, col, colPart.x1);
            break;
          }
          for (const col of shownCols) drawCell(row, col, colPart.x1);
        }

        if (!isPicking) {
          const many = selection.ranges.length > 1 || range.r1 !== range.r2 || range.c1 !== range.c2;
          if (many) {
            ctx.fillStyle = theme.selection;
            for (const selected of selection.ranges) {
              const rect = geometry.rangeRect(selected);
              ctx.fillRect(rect.x, rect.y, rect.width - 1, rect.height - 1);
            }
            for (const selected of selection.ranges) outline(selected, theme.accent, 1);
          }
          const { active } = selection;
          outline({ r1: active.row, c1: active.col, r2: active.row, c2: active.col }, theme.accent, 2);
        }
        const spill = engine.spillAt(sheet.id, selection.active.row, selection.active.col);
        if (spill) outline(spill.range, theme.accent, 1, [2, 2]);
        for (const { range: ref, color } of overlay.outlines) {
          const rect = geometry.rangeRect(ref);
          ctx.fillStyle = theme.refs[color % theme.refs.length];
          ctx.globalAlpha = 0.1;
          ctx.fillRect(rect.x, rect.y, rect.width - 1, rect.height - 1);
          ctx.globalAlpha = 1;
          outline(ref, theme.refs[color % theme.refs.length], 2, [4, 3]);
        }
        if (overlay.clip) outline(overlay.clip, theme.accent, 2, [5, 3]);
        if (overlay.target) outline(overlay.target, theme.headerText, 1, [3, 3]);
      });
    }
  }

  if (!session.edit && selection.ranges.length === 1) {
    const handle = geometry.handleAt(range);
    if (handle && handle.x > HEADER_WIDTH && handle.y > HEADER_HEIGHT) {
      ctx.fillStyle = theme.handle;
      ctx.beginPath();
      ctx.arc(handle.x - 1, handle.y - 1, 5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = theme.accent;
      ctx.beginPath();
      ctx.arc(handle.x - 1, handle.y - 1, 4, 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  // Headers.
  const headerCell = (axis: 'row' | 'col', line: number): void => {
    const isRow = axis === 'row';
    const { x, y } = isRow ? { x: 0, y: geometry.rowY(line) } : { x: geometry.colX(line), y: 0 };
    const w = isRow ? HEADER_WIDTH : colSize(line);
    const h = isRow ? rowSize(line) : HEADER_HEIGHT;
    const inside = selection.ranges.filter((r) => (isRow ? line >= r.r1 && line <= r.r2 : line >= r.c1 && line <= r.c2));
    const whole = inside.some((r) => (isRow ? r.c1 === 0 && r.c2 === sheet.cols - 1 : r.r1 === 0 && r.r2 === sheet.rows - 1));
    ctx.fillStyle = whole ? theme.headerSelected : inside.length ? theme.headerActive : theme.header;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = theme.line;
    ctx.fillRect(isRow ? 0 : x + w - 1, isRow ? y + h - 1 : 0, isRow ? w : 1, isRow ? 1 : h);
    ctx.fillStyle = whole ? theme.headerSelectedText : theme.headerText;
    if (h >= 10) ctx.fillText(isRow ? String(line + 1) : colName(line), x + w / 2, y + h / 2 + 0.5);
    // Arrows beside hidden lines; clicking them brings the lines back.
    const layout = isRow ? rows : cols;
    const arrow = (at: number, step: 1 | -1): void => {
      const cx = isRow ? 8 : at;
      const cy = isRow ? at : h / 2;
      const along = 3 * step;
      ctx.beginPath();
      if (isRow) {
        ctx.moveTo(cx - 4, cy - along / 2);
        ctx.lineTo(cx + 4, cy - along / 2);
        ctx.lineTo(cx, cy + along);
      } else {
        ctx.moveTo(cx - along / 2, cy - 4);
        ctx.lineTo(cx - along / 2, cy + 4);
        ctx.lineTo(cx + along, cy);
      }
      ctx.fill();
    };
    const start = isRow ? y : x;
    const size = isRow ? h : w;
    if (line + 1 < layout.count && layout.size(line + 1) === 0) arrow(start + size - (isRow ? 4 : 8), 1);
    if (line > 0 && layout.size(line - 1) === 0) arrow(start + (isRow ? 4 : 8), -1);
  };
  ctx.font = theme.ui;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const part of colParts) {
    clipTo({ x: part.x0, y: 0, width: part.x1 - part.x0, height: HEADER_HEIGHT }, () => {
      for (const col of lines(part.from, part.to, colSize)) headerCell('col', col);
    });
  }
  for (const part of rowParts) {
    clipTo({ x: 0, y: part.y0, width: HEADER_WIDTH, height: part.y1 - part.y0 }, () => {
      for (const row of lines(part.from, part.to, rowSize)) headerCell('row', row);
    });
  }
  ctx.fillStyle = theme.header;
  ctx.fillRect(0, 0, HEADER_WIDTH, HEADER_HEIGHT);
  ctx.fillStyle = theme.line;
  ctx.fillRect(0, HEADER_HEIGHT - 1, gridRight, 1);
  ctx.fillRect(HEADER_WIDTH - 1, 0, 1, gridBottom);
  ctx.fillStyle = theme.frozen;
  ctx.fillRect(sheet.frozenCols ? splitX - 2 : HEADER_WIDTH - 3, 0, 3, sheet.frozenCols ? gridBottom : HEADER_HEIGHT);
  ctx.fillRect(0, sheet.frozenRows ? splitY - 2 : HEADER_HEIGHT - 3, sheet.frozenRows ? gridRight : HEADER_WIDTH, 3);

  ctx.fillStyle = theme.accent;
  const { drop, resize } = overlay;
  if (drop) {
    const layout = drop.axis === 'row' ? rows : cols;
    const last = drop.line >= layout.count;
    const at = drop.axis === 'row'
      ? (last ? geometry.rowY(drop.line - 1) + rowSize(drop.line - 1) : geometry.rowY(drop.line))
      : (last ? geometry.colX(drop.line - 1) + colSize(drop.line - 1) : geometry.colX(drop.line));
    if (drop.axis === 'row') ctx.fillRect(0, at - 2, width, 3);
    else ctx.fillRect(at - 2, 0, 3, height);
  }
  if (resize) {
    if (resize.axis === 'row') ctx.fillRect(0, resize.at - 1, width, 1);
    else ctx.fillRect(resize.at - 1, 0, 1, height);
  }
};
