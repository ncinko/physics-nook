/** Draws the grid. Only what is on screen is visited, however large the sheet. */
import { cellKey, colName, intersects } from '../../lib/sheets/address';
import type { CellRange } from '../../lib/sheets/address';
import { defaultAlign, displayText } from '../../lib/sheets/display';
import { HEADER_HEIGHT, HEADER_WIDTH } from '../../lib/sheets/layout';
import { isCovered, mergeAt } from '../../lib/sheets/merges';
import { formatColor, formatNumber } from '../../lib/sheets/numberFormat';
import { lastRange } from '../../lib/sheets/selection';
import { cssFont, fontPixels, lineHeight, wrapText } from '../../lib/sheets/styles';
import { inputProblem } from '../../lib/sheets/validation';
import { isError } from '../../lib/sheets/values';
import type { Border, Cell, CellStyle, Side } from '../../lib/sheets/workbook';
import { PART_SIZE, partOf } from './cellParts';
import { isDark, onDark, textOn } from './colors';
import type { GridGeometry, Rect } from './gridGeometry';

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
  note: string;
  link: string;
  found: string;
  guide: string;
  dark: boolean;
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
    note: read('note'),
    link: read('link'),
    found: read('found'),
    guide: read('guide'),
    dark: isDark(read('cell')),
    handle: read('cell'),
    ui: `12px ${style.fontFamily}`,
    refs: Array.from({ length: REF_COLORS }, (_, i) => read(`ref-${i}`)),
  };
};

/** Things drawn over the cells while something is being dragged or chosen. */
export interface Overlay {
  outlines: { range: CellRange; color: number }[];
  /** Cells a lesson points at. */
  guides: readonly CellRange[];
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

const DASHES: Partial<Record<Border['style'], number[]>> = { dashed: [4, 2], dotted: [1, 1] };
const WIDTHS: Record<Border['style'], number> = { thin: 1, dashed: 1, dotted: 1, medium: 2, thick: 3, double: 3 };

/** Draws the funnel, tick box or arrow of a cell. */
const drawPart = (ctx: CanvasRenderingContext2D, geometry: GridGeometry, theme: GridTheme, color: string, row: number, col: number): void => {
  const part = partOf(geometry, row, col);
  if (!part) return;
  const { sheet, engine } = geometry.session;
  const { x, y } = part.rect;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (part.kind === 'checkbox') {
    const isOn = engine.value(sheet.id, row, col) === true;
    ctx.roundRect(x + 2, y + 2, 12, 12, 2);
    if (!isOn) ctx.stroke();
    else {
      ctx.fillStyle = theme.accent;
      ctx.fill();
      ctx.strokeStyle = theme.cell;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 4.5, y + 8.2);
      ctx.lineTo(x + 7, y + 10.7);
      ctx.lineTo(x + 11.6, y + 5.4);
      ctx.stroke();
    }
  } else if (part.kind === 'list') {
    ctx.moveTo(x + 4, y + 6);
    ctx.lineTo(x + 12, y + 6);
    ctx.lineTo(x + 8, y + 11);
    ctx.fill();
  } else {
    const isUsed = sheet.filter!.columns.some((column) => column.col === col);
    if (isUsed) {
      ctx.fillStyle = theme.accent;
      ctx.roundRect(x, y, PART_SIZE, PART_SIZE, 3);
      ctx.fill();
      ctx.strokeStyle = theme.cell;
      ctx.beginPath();
    }
    for (const [i, half] of [5, 3, 1].entries()) {
      ctx.moveTo(x + 8 - half, y + 4.5 + i * 3.5);
      ctx.lineTo(x + 8 + half, y + 4.5 + i * 3.5);
    }
    ctx.stroke();
  }
};

/** `ratio` is canvas pixels per grid pixel: the screen's own ratio times the zoom. */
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

  /** A cell's style with everything that conditional formats and alternating colours add. */
  const styleOf = (cell: Cell | undefined, row: number, col: number): CellStyle | undefined => {
    const added = session.conditionalStyle(row, col);
    return added ? { ...cell?.style, ...added } : cell?.style;
  };
  const shownColor = (color: string, fill: string | undefined): string => (theme.dark && !fill ? onDark(color, theme.cell) : color);
  let font = '';
  const useFont = (style: CellStyle | undefined): void => {
    const next = cssFont(style);
    if (next !== font) ctx.font = font = next;
  };
  const isEmpty = (row: number, col: number): boolean =>
    engine.value(sheet.id, row, col) === null && !(sheet.merges.length && mergeAt(sheet.merges, row, col)) && !sheet.cells.get(cellKey(row, col))?.rule;

  /** Draws what a cell says. Text runs over empty cells beside it, as far as `from` and `to`. */
  const drawCell = (row: number, col: number, from: number, to: number): void => {
    const merge = sheet.merges.length ? mergeAt(sheet.merges, row, col) : null;
    if (merge && (merge.r1 !== row || merge.c1 !== col)) return;
    const cell = sheet.cells.get(cellKey(row, col));
    const value = engine.value(sheet.id, row, col);
    if (value === null && !cell) return;
    const { x, y, width: w, height: h } = merge ? geometry.rangeRect(merge) : geometry.cellRect(row, col);
    const style = styleOf(cell, row, col);
    const isLink = cell?.link !== undefined;
    const isBroken = isError(value);
    const numberColor = typeof value === 'number' && style?.numberFormat ? formatColor(value, style.numberFormat) : undefined;
    const chosen = numberColor ?? style?.color;
    const color = isBroken ? (style?.fill ? textOn(style.fill) : theme.error)
      : chosen ? shownColor(chosen, style?.fill)
      : isLink && !style?.fill ? theme.link
      : style?.fill ? textOn(style.fill) : theme.text;
    const isBeingEdited = editing?.row === row && editing.col === col;
    const part = cell?.rule || sheet.filter ? partOf(geometry, row, col) : null;

    if (value !== null && !isBeingEdited && part?.kind !== 'checkbox') {
      useFont(style);
      const line = lineHeight(style?.size);
      const isFormulaText = session.view.formulas && cell?.f !== undefined;
      const align = isFormulaText ? 'left' : (style?.align ?? defaultAlign(value));
      const room = w - 2 * CELL_PADDING + 2 - (part ? PART_SIZE : 0);
      let text = isFormulaText ? cell.f! : displayText(value, style?.numberFormat);
      if (typeof value === 'number' && !isFormulaText && !style?.rotate) text = fitNumber(ctx, value, text, style?.numberFormat !== undefined, room);
      const measure = (part: string): number => ctx.measureText(part).width;
      const parts = style?.wrap === 'wrap' ? wrapText(text, room, measure) : text.includes('\n') ? text.split('\n') : [text];
      const widest = Math.max(...parts.map(measure));

      if (style?.rotate) {
        const turn = (style.rotate * Math.PI) / 180;
        const tall = parts.length * line;
        const boxWidth = Math.abs(widest * Math.cos(turn)) + Math.abs(tall * Math.sin(turn));
        const boxHeight = Math.abs(widest * Math.sin(turn)) + Math.abs(tall * Math.cos(turn));
        const cx = align === 'left' ? x + 2 + boxWidth / 2 : align === 'right' ? x + w - 3 - boxWidth / 2 : x + w / 2;
        const cy = style.valign === 'top' ? y + 2 + boxHeight / 2 : style.valign === 'middle' ? y + h / 2 : y + h - 3 - boxHeight / 2;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w - 1, h - 1);
        ctx.clip();
        ctx.translate(cx, cy);
        ctx.rotate(-turn);
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        parts.forEach((part, i) => ctx.fillText(part, 0, (i - (parts.length - 1) / 2) * line));
        ctx.restore();
      } else {
        let left = x;
        let right = x + w;
        if (typeof value === 'string' && !style?.wrap && !merge && !part) {
          const spare = widest + 2 * CELL_PADDING - w;
          const needLeft = align === 'right' ? spare : align === 'center' ? spare / 2 : 0;
          const needRight = align === 'left' ? spare - CELL_PADDING : align === 'center' ? spare / 2 : 0;
          const canUse = (next: number): boolean => !(editing?.row === row && editing.col === next) && isEmpty(row, next);
          for (let next = col + 1; right < x + w + needRight && right < to && next < sheet.cols && canUse(next); next += 1) right += colSize(next);
          for (let next = col - 1; left > x - needLeft && left > from && next >= 0 && canUse(next); next -= 1) left -= colSize(next);
          // Hide the grid lines the text runs across.
          if (sheet.gridlines && (right > x + w || left < x)) {
            ctx.fillStyle = theme.cell;
            const [first, last] = [Math.max(left, x - needLeft), Math.min(right, x + w + needRight + 2)];
            const cover = (edge: number, a: number, b: number): void => {
              // A filled cell on either side has already covered this line.
              if (!sheet.cells.get(cellKey(row, a))?.style?.fill && !sheet.cells.get(cellKey(row, b))?.style?.fill && !session.conditionalStyle(row, b)?.fill) ctx.fillRect(edge - 1, y, 1, h - 1);
            };
            for (let next = col, edge = x + w; edge < last; next += 1, edge += colSize(next)) if (colSize(next)) cover(edge, next, next + 1);
            for (let next = col, edge = x; edge > first; next -= 1, edge -= colSize(next)) cover(edge, next - 1, next);
          }
        }
        if (part) right = part.rect.x;
        const start = align === 'left' ? x + CELL_PADDING - 1 : align === 'right' ? right - CELL_PADDING + (part ? 2 : 0) : x + w / 2;
        // The first and last lines keep the same distance from the edges as a single line does.
        const down = Math.round(line * 0.24) + 1;
        const base = style?.valign === 'top' ? y + line - down + 2
          : style?.valign === 'middle' ? y + (h - parts.length * line) / 2 + line - down
          : y + h - 1 - down - (parts.length - 1) * line;
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, y, right - left - 1, h - 1);
        ctx.clip();
        ctx.fillStyle = color;
        ctx.textAlign = align;
        parts.forEach((part, i) => {
          const at = base + i * line;
          ctx.fillText(part, start, at);
          if (!style?.underline && !style?.strike && !isLink) return;
          const length = measure(part);
          const from = align === 'left' ? start : align === 'right' ? start - length : start - length / 2;
          const thick = Math.max(1, Math.round(fontPixels(style?.size) / 14));
          if (style?.underline || isLink) ctx.fillRect(from, at + 2, length, thick);
          if (style?.strike) ctx.fillRect(from, Math.round(at - fontPixels(style.size) * 0.3), length, thick);
        });
        ctx.restore();
      }
    }
    if (part) drawPart(ctx, geometry, theme, style?.fill ? textOn(style.fill) : theme.headerText, row, col);
    const isRefused = cell?.rule !== undefined && !cell.rule.strict && inputProblem(engine, sheet.id, row, col, cell.rule, value, cell.style?.numberFormat) !== null;
    if ((isBroken || cell?.note !== undefined || isRefused) && w > 8) {
      ctx.fillStyle = isBroken || isRefused ? theme.error : theme.note;
      ctx.beginPath();
      ctx.moveTo(x + w - 7, y);
      ctx.lineTo(x + w - 1, y);
      ctx.lineTo(x + w - 1, y + 6);
      ctx.fill();
    }
  };

  /** Fills a cell to its edges, over the grid lines around it. */
  const drawFill = (row: number, col: number): void => {
    const merge = sheet.merges.length ? mergeAt(sheet.merges, row, col) : null;
    if (merge && (merge.r1 !== row || merge.c1 !== col)) return;
    const fill = styleOf(sheet.cells.get(cellKey(row, col)), row, col)?.fill;
    if (!fill && !merge) return;
    const { x, y, width: w, height: h } = merge ? geometry.rangeRect(merge) : geometry.cellRect(row, col);
    ctx.fillStyle = fill ?? theme.cell;
    if (fill) ctx.fillRect(x - 1, y - 1, w + 1, h + 1);
    else ctx.fillRect(x, y, w - 1, h - 1);
  };

  const drawBorders = (row: number, col: number): void => {
    const cell = sheet.cells.get(cellKey(row, col));
    if (!cell?.style?.borders) return;
    const { x, y, width: w, height: h } = geometry.cellRect(row, col);
    const merge = sheet.merges.length ? mergeAt(sheet.merges, row, col) : null;
    for (const [side, border] of Object.entries(cell.style.borders) as [Side, Border][]) {
      // Lines between the cells of a merge are not shown.
      if (merge && ((side === 'top' && row > merge.r1) || (side === 'bottom' && row < merge.r2) || (side === 'left' && col > merge.c1) || (side === 'right' && col < merge.c2))) continue;
      const width = WIDTHS[border.style];
      ctx.strokeStyle = shownColor(border.color, undefined);
      ctx.lineWidth = border.style === 'double' ? 1 : width;
      ctx.setLineDash(DASHES[border.style] ?? []);
      const isUpright = side === 'left' || side === 'right';
      const at = { top: y - 0.5, bottom: y + h - 0.5, left: x - 0.5, right: x + w - 0.5 }[side] + (width === 2 ? 0.5 : 0);
      ctx.beginPath();
      for (const shift of border.style === 'double' ? [-1, 1] : [0]) {
        if (isUpright) {
          ctx.moveTo(at + shift, y - 1);
          ctx.lineTo(at + shift, y + h);
        } else {
          ctx.moveTo(x - 1, at + shift);
          ctx.lineTo(x + w, at + shift);
        }
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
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
        if (sheet.gridlines) {
          ctx.fillStyle = theme.line;
          for (const col of shownCols) ctx.fillRect(geometry.colX(col) + colSize(col) - 1, pane.y, 1, Math.min(gridBottom, rowPart.y1) - pane.y);
          for (const row of shownRows) ctx.fillRect(pane.x, geometry.rowY(row) + rowSize(row) - 1, Math.min(gridRight, colPart.x1) - pane.x, 1);
        }

        // Merges that begin off screen still reach into it.
        const cut = sheet.merges.filter((merge) =>
          intersects(merge, { r1: rowPart.from, r2: rowPart.to, c1: colPart.from, c2: colPart.to }) && (merge.r1 < rowPart.from || merge.c1 < colPart.from || !rowSize(merge.r1) || !colSize(merge.c1)));
        for (const row of shownRows) for (const col of shownCols) drawFill(row, col);
        for (const merge of cut) drawFill(merge.r1, merge.c1);

        font = '';
        ctx.textBaseline = 'alphabetic';
        for (const row of shownRows) {
          // Text that starts off screen may still reach into it, from either side.
          for (let col = colPart.from - 1, tries = 0; col >= 0 && tries < 40 && isEmpty(row, colPart.from); col -= 1, tries += 1) {
            if (isEmpty(row, col)) continue;
            if (!isCovered(sheet.merges, row, col)) drawCell(row, col, colPart.x0, colPart.x1);
            break;
          }
          for (let col = colPart.to + 1, tries = 0; col < sheet.cols && tries < 40 && isEmpty(row, colPart.to); col += 1, tries += 1) {
            if (isEmpty(row, col)) continue;
            if (!isCovered(sheet.merges, row, col)) drawCell(row, col, colPart.x0, colPart.x1);
            break;
          }
          for (const col of shownCols) drawCell(row, col, colPart.x0, colPart.x1);
        }
        for (const merge of cut) drawCell(merge.r1, merge.c1, colPart.x0, colPart.x1);
        for (const row of shownRows) for (const col of shownCols) drawBorders(row, col);

        if (session.view.found) {
          ctx.fillStyle = theme.found;
          for (const row of shownRows) {
            for (const col of shownCols) {
              if (!session.view.found.has(cellKey(row, col))) continue;
              const rect = geometry.cellRect(row, col);
              ctx.fillRect(rect.x, rect.y, rect.width - 1, rect.height - 1);
            }
          }
        }
        if (!isPicking) {
          if (session.hasMany) {
            ctx.fillStyle = theme.selection;
            for (const selected of selection.ranges) {
              const rect = geometry.rangeRect(selected);
              ctx.fillRect(rect.x, rect.y, rect.width - 1, rect.height - 1);
            }
            for (const selected of selection.ranges) outline(selected, theme.accent, 1);
          }
          outline(session.cellRange(selection.active), theme.accent, 2);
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
        for (const guide of overlay.guides) outline(guide, theme.guide, 3);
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
    // Row numbers in a filtered table are coloured, a sign that some are missing.
    const isFiltered = isRow && sheet.filter !== null && sheet.filter.columns.length > 0 && line >= sheet.filter.range.r1 && line <= sheet.filter.range.r2;
    ctx.fillStyle = whole ? theme.headerSelectedText : isFiltered ? theme.accent : theme.headerText;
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
    if (line + 1 < layout.count && layout.size(line + 1) === 0 && session.hasHidden(axis, line + 1, line + 1)) arrow(start + size - (isRow ? 4 : 8), 1);
    if (line > 0 && layout.size(line - 1) === 0 && session.hasHidden(axis, line - 1, line - 1)) arrow(start + (isRow ? 4 : 8), -1);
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
