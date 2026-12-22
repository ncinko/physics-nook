/** What the toolbar and the Format menu do to the selected cells. */
import { cellKey, contains, intersects } from './address.ts';
import type { CellPos, CellRange } from './address.ts';
import type { CellChange, Command } from './commands.ts';
import { isDatePattern } from './numberFormat.ts';
import { expandRange } from './merges.ts';
import { isFullCols, isFullRows, lastRange } from './selection.ts';
import type { Session } from './session.ts';
import { changeDecimals, patchBorders, patchStyle, withStyle } from './styles.ts';
import type { BorderTarget, StylePatch } from './styles.ts';
import { withoutContent } from './workbook.ts';
import type { Banding, Border, Cell, CellStyle, SheetFeatures, Side } from './workbook.ts';

const MAX_STYLED = 300_000;

const cellAt = (session: Session, { row, col }: CellPos): Cell | undefined => session.sheet.cells.get(cellKey(row, col));

/** The style shown by the toolbar. */
export const activeStyle = (session: Session): CellStyle => cellAt(session, session.selection.active)?.style ?? {};

const changeCells = (session: Session, name: string, change: (cell: Cell | undefined, pos: CellPos, range: CellRange) => Cell | null, ranges = session.selection.ranges): void => {
  const { sheet } = session;
  const total = ranges.reduce((sum, r) => sum + (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1), 0);
  if (total > MAX_STYLED) {
    session.say('That is too many cells to format at once. Select the ones with data (Ctrl+A once).');
    return;
  }
  const cells: CellChange[] = [];
  ranges.forEach((range, i) => {
    for (let row = range.r1; row <= range.r2; row += 1) {
      for (let col = range.c1; col <= range.c2; col += 1) {
        if (ranges.slice(0, i).some((earlier) => contains(earlier, row, col))) continue;
        const old = sheet.cells.get(cellKey(row, col));
        const cell = change(old, { row, col }, range);
        if (cell !== (old ?? null)) cells.push({ row, col, cell });
      }
    }
  });
  if (cells.length) session.run(name, { type: 'setCells', sheetId: sheet.id, cells }, session.selection);
};

const same = (a: CellStyle | undefined, b: CellStyle | undefined): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export const applyStyle = (session: Session, patch: StylePatch, name = 'format'): void => {
  // Cells that shared a style go on sharing one, which keeps memory and files small.
  const done = new Map<CellStyle | undefined, CellStyle | undefined>();
  changeCells(session, name, (cell) => {
    const old = cell?.style;
    if (!done.has(old)) {
      const next = patchStyle(old, patch);
      done.set(old, same(old, next) ? old : next);
    }
    const style = done.get(old);
    return style === old ? (cell ?? null) : withStyle(cell, style);
  });
};

/** Bold and the like: on for all, unless the active cell already has it. */
export const toggleStyle = (session: Session, key: 'bold' | 'italic' | 'underline' | 'strike'): void =>
  applyStyle(session, { [key]: activeStyle(session)[key] ? null : true }, key);

export const clearFormat = (session: Session): void => {
  session.transact('clear format', () => {
    changeCells(session, 'clear format', (cell) => (cell?.style ? withStyle(cell, undefined) : (cell ?? null)));
  });
};

export const stepDecimals = (session: Session, step: 1 | -1): void => {
  const { active } = session.selection;
  const value = session.engine.value(session.activeSheetId, active.row, active.col);
  const pattern = changeDecimals(activeStyle(session).numberFormat, step, typeof value === 'number' ? value : null);
  if (pattern) applyStyle(session, { numberFormat: pattern }, 'decimal places');
  else session.say('Decimal places apply to numbers. This cell is formatted as a date, a time or text.');
};

export const stepSize = (session: Session, step: 1 | -1): void => {
  const size = Math.max(6, Math.min(100, (activeStyle(session).size ?? 10) + step));
  applyStyle(session, { size: size === 10 ? null : size }, 'font size');
};

const OPPOSITE: Record<Side, [Side, number, number]> = { top: ['bottom', -1, 0], bottom: ['top', 1, 0], left: ['right', 0, -1], right: ['left', 0, 1] };

/** Draws borders. Each edge is kept on one side only, so the neighbour's copy is removed. */
export const applyBorders = (session: Session, target: BorderTarget, border: Border): void => {
  const { sheet, selection } = session;
  const cells = new Map<number, CellChange>();
  const read = (row: number, col: number): Cell | null => {
    const key = cellKey(row, col);
    return cells.has(key) ? cells.get(key)!.cell : (sheet.cells.get(key) ?? null);
  };
  const ranges = selection.ranges.map((range) => ({
    ...range,
    // A border on every cell of an empty column is rarely wanted, and very slow to print.
    r2: isFullCols(sheet, range) && !isFullRows(sheet, range) ? Math.max(range.r1, session.engine.usedSize(sheet.id).rows - 1) : range.r2,
  }));
  if (ranges.reduce((sum, r) => sum + (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1), 0) > MAX_STYLED) {
    session.say('That is too many cells for borders. Select the ones with data.');
    return;
  }
  for (const range of ranges) {
    for (let row = range.r1; row <= range.r2; row += 1) {
      for (let col = range.c1; col <= range.c2; col += 1) {
        const old = read(row, col);
        const style = patchBorders(old?.style, range, { row, col }, target, border);
        if (same(old?.style, style)) continue;
        cells.set(cellKey(row, col), { row, col, cell: withStyle(old ?? undefined, style) });
      }
    }
    // The cells just outside may have drawn the same edges.
    for (const [side, line] of [['top', range.r1], ['bottom', range.r2], ['left', range.c1], ['right', range.c2]] as const) {
      if (target !== 'none' && target !== 'all' && target !== 'outer' && target !== side) continue;
      const [facing, dRow, dCol] = OPPOSITE[side];
      const [from, to] = dRow ? [range.c1, range.c2] : [range.r1, range.r2];
      for (let i = from; i <= to; i += 1) {
        const [row, col] = dRow ? [line + dRow, i] : [i, line + dCol];
        const cell = row < 0 || col < 0 ? null : read(row, col);
        if (!cell?.style?.borders?.[facing]) continue;
        const { [facing]: _, ...left } = cell.style.borders;
        cells.set(cellKey(row, col), { row, col, cell: withStyle(cell, patchStyle(cell.style, { borders: Object.keys(left).length ? left : null })) });
      }
    }
  }
  if (cells.size) session.run('borders', { type: 'setCells', sheetId: sheet.id, cells: [...cells.values()] }, selection);
};

export const isMerged = (session: Session): boolean => session.sheet.merges.some((merge) => session.selection.ranges.some((range) => intersects(merge, range)));

/** Merges the selection into one cell, or into one per row or per column. Only the first value of each is kept. */
export const mergeSelection = (session: Session, how: 'all' | 'horizontal' | 'vertical'): void => {
  const { sheet, selection } = session;
  if (selection.ranges.length > 1 || isFullRows(sheet, selection.ranges[0]) || isFullCols(sheet, selection.ranges[0])) {
    session.say('Select one block of cells to merge, not whole rows or columns.');
    return;
  }
  const range = expandRange(sheet.merges, lastRange(selection));
  const { filter } = sheet;
  if (filter && intersects(filter.range, range) && range.r1 !== range.r2) {
    session.say('Cells inside a filter cannot be merged across rows.');
    return;
  }
  const { r1, c1, r2, c2 } = range;
  const blocks: CellRange[] = how === 'all' ? [range]
    : how === 'horizontal' ? Array.from({ length: r2 - r1 + 1 }, (_, i) => ({ ...range, r1: r1 + i, r2: r1 + i }))
    : Array.from({ length: c2 - c1 + 1 }, (_, i) => ({ ...range, c1: c1 + i, c2: c1 + i }));
  const merges = blocks.filter((b) => b.r1 !== b.r2 || b.c1 !== b.c2);
  if (!merges.length) {
    session.say('Select two or more cells to merge.');
    return;
  }
  const cells: CellChange[] = [];
  let lost = false;
  for (const block of merges) {
    const held: Cell[] = [];
    for (let row = block.r1; row <= block.r2; row += 1) {
      for (let col = block.c1; col <= block.c2; col += 1) {
        const cell = sheet.cells.get(cellKey(row, col));
        if (cell && (cell.f !== undefined || cell.v !== undefined)) held.push(cell);
        if (cell && (row !== block.r1 || col !== block.c1)) cells.push({ row, col, cell: withoutContent(cell) });
      }
    }
    if (held.length) {
      const first = sheet.cells.get(cellKey(block.r1, block.c1));
      if (held[0] !== first) cells.push({ row: block.r1, col: block.c1, cell: { ...withoutContent(first), ...held[0], ...(first?.style ? { style: first.style } : {}) } });
    }
    lost ||= held.length > 1;
  }
  const commands: Command[] = [
    ...(cells.length ? [{ type: 'setCells', sheetId: sheet.id, cells } as const] : []),
    { type: 'setFeatures', sheetId: sheet.id, features: { merges: [...sheet.merges.filter((merge) => !intersects(merge, range)), ...merges] } },
  ];
  session.run('merge', { type: 'batch', commands }, selection);
  if (lost) session.say('Merged. Only the first value was kept; undo brings the others back.');
};

export const unmerge = (session: Session): void => {
  const { sheet, selection } = session;
  const merges = sheet.merges.filter((merge) => !selection.ranges.some((range) => intersects(merge, range)));
  if (merges.length !== sheet.merges.length) session.run('unmerge', { type: 'setFeatures', sheetId: sheet.id, features: { merges } }, selection);
};

// --- The paint roller ------------------------------------------------------------------

export const pickUpFormat = (session: Session, keep = false): void => {
  if (session.roller) {
    session.setRoller(null);
    return;
  }
  const range = lastRange(session.selection);
  const rows = Math.min(100, range.r2 - range.r1 + 1);
  const cols = Math.min(100, range.c2 - range.c1 + 1);
  session.setRoller({
    keep,
    styles: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => cellAt(session, { row: range.r1 + r, col: range.c1 + c })?.style)),
  });
};

export const paintFormat = (session: Session): void => {
  const { roller } = session;
  if (!roller) return;
  const { styles } = roller;
  let [range] = session.selection.ranges.slice(-1);
  // One clicked cell receives the whole pattern.
  if (!session.hasMany) range = { ...range, r2: Math.min(session.sheet.rows - 1, range.r1 + styles.length - 1), c2: Math.min(session.sheet.cols - 1, range.c1 + styles[0].length - 1) };
  changeCells(session, 'paint format', (cell, { row, col }) => {
    const style = styles[(row - range.r1) % styles.length][(col - range.c1) % styles[0].length];
    return cell?.style === style ? (cell ?? null) : withStyle(cell, style);
  }, [range]);
  if (!roller.keep) session.setRoller(null);
};

// --- Other things on cells ---------------------------------------------------------------

export const setNote = (session: Session, note: string): void => {
  const { active } = session.selection;
  const text = note.trim();
  const { note: old, ...rest } = cellAt(session, active) ?? {};
  if (text === (old ?? '')) return;
  const next = text ? { ...rest, note: text } : rest;
  session.run('note', { type: 'setCells', sheetId: session.activeSheetId, cells: [{ ...active, cell: Object.keys(next).length ? next : null }] }, session.selection);
};

/** Only web, mail and phone addresses: anything else could run code when clicked. */
export const cleanLink = (text: string): string | null => {
  const trimmed = text.trim();
  const full = /^[a-z][a-z\d+.-]*:/i.test(trimmed) && !/^[\w.-]+:\d/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const { protocol, hostname } = new URL(full);
    if (protocol === 'mailto:' || protocol === 'tel:') return full;
    return (protocol === 'http:' || protocol === 'https:') && hostname.includes('.') ? full : null;
  } catch {
    return null;
  }
};

export const setLink = (session: Session, link: string | null, text?: string): void => {
  const { active } = session.selection;
  const { link: _, ...rest } = cellAt(session, active) ?? {};
  const shown = rest.f === undefined && text !== undefined && text !== '' ? { ...rest, v: text } : rest;
  const next = link ? { ...shown, link } : shown;
  session.run('link', { type: 'setCells', sheetId: session.activeSheetId, cells: [{ ...active, cell: Object.keys(next).length ? next : null }] }, session.selection);
};

export const setFeature = (session: Session, name: string, features: Partial<SheetFeatures>): boolean =>
  session.run(name, { type: 'setFeatures', sheetId: session.activeSheetId, features }, session.selection);

export const setBanding = (session: Session, range: CellRange, colors: Omit<Banding, 'range'> | null): void => {
  const banding = session.sheet.banding.filter((band) => !intersects(band.range, range));
  setFeature(session, 'alternating colours', { banding: colors ? [...banding, { range, ...colors }] : banding });
};

export const canStepDecimals = (style: CellStyle): boolean => style.numberFormat === undefined || (style.numberFormat !== '@' && !isDatePattern(style.numberFormat));
