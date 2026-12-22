import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent, Ref, RefObject } from 'react';
import { cellKey, cellName, contains } from '../../lib/sheets/address';
import type { CellPos, CellRange } from '../../lib/sheets/address';
import { coloredRefs } from '../../lib/sheets/formulaAssist';
import { COL_WIDTH, HEADER_HEIGHT, HEADER_WIDTH, ROW_HEIGHT } from '../../lib/sheets/layout';
import { refRange } from '../../lib/sheets/rewrite';
import { isFullCols, isFullRows, lastRange, selectCell } from '../../lib/sheets/selection';
import type { Session } from '../../lib/sheets/session';
import { toggleCheckboxes } from '../../lib/sheets/dataActions';
import { paintFormat } from '../../lib/sheets/formatting';
import { cssFont, lineHeight } from '../../lib/sheets/styles';
import { inputProblem } from '../../lib/sheets/validation';
import { explainError, isError } from '../../lib/sheets/values';
import { MAX_SHEET_ROWS } from '../../lib/sheets/workbook';
import { partOf } from './cellParts';
import type { CellPart } from './cellParts';
import ChartLayer from './ChartLayer';
import type { ChartHandlers } from './ChartLayer';
import LinkCard from './LinkCard';
import { chartPane, chartPlace, chartRanges, findChart } from '../../lib/sheets/chartActions';
import { onThemeChange } from '../shared/themeColors';
import FormulaText from './FormulaText';
import { fitLines, measureText } from './fitLines';
import { GridGeometry } from './gridGeometry';
import type { Hit } from './gridGeometry';
import { paintGrid, readTheme } from './gridPainter';
import type { GridTheme, Overlay } from './gridPainter';

export interface GridHandle {
  /** Back to the first rows and columns after the frozen ones. */
  scrollHome: () => void;
  pageRows: () => number;
  reveal: () => void;
  /** Just below a cell, in the window. */
  below: (pos: CellPos) => { x: number; y: number };
  /** Room for cells, in the sheet's own pixels. */
  room: () => { width: number; height: number };
  /** Scrolls the selected chart into view. */
  revealChart: () => void;
}

interface GridProps {
  session: Session;
  ref: Ref<GridHandle>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  editorRef: RefObject<HTMLDivElement | null>;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** A right click on the cells, or the menu key. */
  onContext: (x: number, y: number) => void;
  /** The button of a list or a filter. */
  onPart: (part: CellPart) => void;
  onEditLink: () => void;
  charts: ChartHandlers;
  /** Cells to point at. */
  guides?: readonly CellRange[];
  /** No button for more rows. */
  isFixed?: boolean;
}

const NO_GUIDES: readonly CellRange[] = [];

interface Drag {
  /** Follows the pointer; called again as the grid scrolls under it. */
  move: (x: number, y: number) => void;
  /** `moved` is false for a plain click. */
  end: (moved: boolean) => void;
  scroll: 'both' | 'row' | 'col' | null;
  x: number;
  y: number;
  startX: number;
  startY: number;
  moved: boolean;
}

const PROBLEM_WIDTH = 260;

const NO_OVERLAY: Pick<Overlay, 'target' | 'drop' | 'resize'> = { target: null, drop: null, resize: null };

/** Where a fill drag to `pos` would reach: straight down, up or across. */
const fillTarget = (source: CellRange, pos: CellPos): CellRange => {
  const down = Math.max(pos.row - source.r2, source.r1 - pos.row, 0);
  const across = Math.max(pos.col - source.c2, source.c1 - pos.col, 0);
  if (down === 0 && across === 0) return source;
  return down >= across
    ? { ...source, r1: Math.min(source.r1, pos.row), r2: Math.max(source.r2, pos.row) }
    : { ...source, c1: Math.min(source.c1, pos.col), c2: Math.max(source.c2, pos.col) };
};

/** What a screen reader says for a cell. */
const describe = (session: Session, { row, col }: CellPos): string => {
  const value = session.engine.value(session.activeSheetId, row, col);
  const text = session.textAt(row, col);
  const formula = text.startsWith('=') ? `, formula ${text}` : '';
  const problem = isError(value) ? `, ${explainError(value).cause}` : '';
  const cell = session.sheet.cells.get(cellKey(row, col));
  const kind = cell?.rule?.type === 'checkbox' ? ', checkbox' : cell?.rule?.type === 'list' || cell?.rule?.type === 'range' ? ', drop-down list' : '';
  const note = cell?.note ? `, note: ${cell.note}` : '';
  const link = cell?.link ? ', link' : '';
  return `${cellName(row, col)}, ${session.shownAt(row, col) || 'empty'}${problem}${formula}${kind}${link}${note}`;
};

export default function Grid({ session, ref, inputRef, editorRef, onKeyDown, onContext, onPart, onEditLink, charts, guides = NO_GUIDES, isFixed = false }: GridProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const dragOverlay = useRef(NO_OVERLAY);
  const theme = useRef<GridTheme | null>(null);
  const frame = useRef(0);
  const pointerType = useRef('mouse');
  const scrolls = useRef(new Map<string, { left: number; top: number }>());
  const [hover, setHover] = useState<{ row: number; col: number; x: number; y: number } | null>(null);
  const { sheet, selection, edit } = session;
  const { active } = selection;
  const { zoom } = session.view;

  const geometry = useCallback((): GridGeometry => {
    const scroller = scrollerRef.current!;
    const scale = session.view.zoom;
    return new GridGeometry(session, scroller.clientWidth / scale, scroller.clientHeight / scale, scroller.scrollLeft / scale, scroller.scrollTop / scale);
  }, [session]);

  const paint = useCallback((): void => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !rootRef.current) return;
    const view = geometry();
    const scale = session.view.zoom;
    const ratio = (window.devicePixelRatio || 1) * scale;
    const width = Math.round(view.width * ratio);
    const height = Math.round(view.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${view.width * scale}px`;
      canvas.style.height = `${view.height * scale}px`;
    }
    theme.current ??= readTheme(rootRef.current);
    const { edit: editing, clip, sheet: shown, workbook } = session;
    const home = editing && workbook.sheets.find((candidate) => candidate.id === editing.sheetId);
    const outlines = (editing ? coloredRefs(editing.text) : []).flatMap(({ ref: node, color }) => {
      const name = node.sheet ?? home!.name;
      if (name.toLowerCase() !== shown.name.toLowerCase()) return [];
      const range = refRange(node);
      if (range.r1 >= shown.rows || range.c1 >= shown.cols) return [];
      return [{ color, range: { ...range, r2: Math.min(range.r2, shown.rows - 1), c2: Math.min(range.c2, shown.cols - 1) } }];
    });
    const chart = editing ? null : findChart(session, session.chartId);
    if (chart) outlines.push(...chartRanges(session, chart).map((range, color) => ({ range, color })));
    paintGrid(ctx, view, theme.current, { ...dragOverlay.current, outlines, guides, clip: clip?.sheetId === shown.id ? clip.range : null }, ratio);

    for (const pane of scrollerRef.current!.querySelectorAll<HTMLElement>('.ns-chart-pane')) {
      const { row, col } = pane.dataset;
      const left = col === 'under' ? view.frozenWidth : 0;
      const top = row === 'under' ? view.frozenHeight : 0;
      const frame = pane.firstElementChild as HTMLElement;
      frame.style.left = `${(HEADER_WIDTH + left) * scale}px`;
      frame.style.top = `${(HEADER_HEIGHT + top) * scale}px`;
      frame.style.width = `${Math.max(0, view.width - HEADER_WIDTH - left) * scale}px`;
      frame.style.height = `${Math.max(0, view.height - HEADER_HEIGHT - top) * scale}px`;
      (frame.firstElementChild as HTMLElement).style.transform = `scale(${scale}) translate(${-left - (col === 'stays' ? 0 : view.scrollX)}px, ${-top - (row === 'stays' ? 0 : view.scrollY)}px)`;
    }

    const editor = editorRef.current;
    if (editor) {
      const at = editing?.sheetId === shown.id ? editing : session.selection.active;
      const rect = view.rangeRect(session.cellRange(at));
      const style = shown.cells.get(cellKey(at.row, at.col))?.style;
      editor.style.transform = `scale(${scale})`;
      editor.style.left = `${(rect.x - HEADER_WIDTH - 1) * scale}px`;
      editor.style.top = `${(rect.y - HEADER_HEIGHT - 1) * scale}px`;
      // Phones zoom the page in on small text, so there the style sheet decides.
      const isTouch = window.matchMedia('(pointer: coarse)').matches;
      editor.style.font = isTouch ? '' : cssFont(style);
      editor.style.lineHeight = isTouch ? '' : `${lineHeight(style?.size)}px`;
      editor.style.minWidth = `${rect.width + 1}px`;
      editor.style.minHeight = `${rect.height + 1}px`;
      editor.style.maxWidth = `${Math.max(rect.width + 1, view.width - rect.x - 4)}px`;
    }
  }, [editorRef, geometry, guides, session]);

  const schedule = useCallback((): void => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(paint);
  }, [paint]);

  const reveal = useCallback((pos: CellPos = session.edit?.point?.focus ?? session.selection.focus): void => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const view = geometry();
    const range = lastRange(session.selection);
    const { left, top } = view.scrollFor(pos);
    // A whole row has no particular column to show, nor a whole column a row.
    const scale = session.view.zoom;
    if ((!isFullRows(session.sheet, range) || session.edit) && left !== view.scrollX) scroller.scrollLeft = left * scale;
    if ((!isFullCols(session.sheet, range) || session.edit) && top !== view.scrollY) scroller.scrollTop = top * scale;
  }, [geometry, session]);

  useImperativeHandle(ref, () => ({
    scrollHome: () => scrollerRef.current?.scrollTo(0, 0),
    pageRows: () => Math.max(1, Math.floor((geometry().height - HEADER_HEIGHT - geometry().frozenHeight) / ROW_HEIGHT) - 1),
    below: (pos) => {
      const box = scrollerRef.current!.getBoundingClientRect();
      const rect = geometry().rangeRect(session.cellRange(pos));
      const scale = session.view.zoom;
      return { x: box.left + Math.max(HEADER_WIDTH, rect.x) * scale, y: box.top + Math.max(HEADER_HEIGHT, rect.y + rect.height) * scale };
    },
    room: () => {
      const { width, height } = geometry();
      return { width: width - HEADER_WIDTH, height: height - HEADER_HEIGHT };
    },
    // After an opening side panel has taken its room.
    revealChart: () => setTimeout(() => {
      const chart = findChart(session, session.chartId);
      const scroller = scrollerRef.current;
      if (!chart || !scroller) return;
      const view = geometry();
      const { x, y } = chartPlace(session, chart);
      const into = (start: number, size: number, from: number, room: number): number => Math.max(0, Math.min(Math.max(from, start + size + 12 - room), start - 12));
      const { row, col } = chartPane(session, chart);
      if (col !== 'stays') scroller.scrollLeft = into(x - view.frozenWidth, chart.width, view.scrollX, view.width - HEADER_WIDTH - view.frozenWidth) * session.view.zoom;
      if (row !== 'stays') scroller.scrollTop = into(y - view.frozenHeight, chart.height, view.scrollY, view.height - HEADER_HEIGHT - view.frozenHeight) * session.view.zoom;
    }, 30),
    // After React has given a longer sheet its new height.
    reveal: () => requestAnimationFrame(() => {
      const { selection: now } = session;
      const extending = now.focus.row !== now.active.row || now.focus.col !== now.active.col;
      const inside = now.active.row !== now.anchor.row || now.active.col !== now.anchor.col;
      reveal(session.edit?.point?.focus ?? (extending && !inside ? now.focus : now.active));
    }),
  }), [geometry, reveal, session]);

  useEffect(() => {
    const [guide] = guides;
    if (!guide) return;
    reveal({ row: guide.r2, col: guide.c2 });
    reveal({ row: guide.r1, col: guide.c1 });
  }, [guides, reveal]);

  // Every change draws the grid again, once per frame.
  useLayoutEffect(schedule);

  useEffect(() => session.setMeasure(measureText), [session]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current!;
    const place = scrolls.current.get(sheet.id) ?? { left: 0, top: 0 };
    scroller.scrollLeft = place.left;
    scroller.scrollTop = place.top;
  }, [sheet.id]);

  useEffect(() => {
    const resized = new ResizeObserver(schedule);
    resized.observe(scrollerRef.current!);
    const stop = onThemeChange(() => {
      theme.current = null;
      schedule();
    });
    void document.fonts?.ready.then(schedule);
    return () => {
      resized.disconnect();
      stop();
      cancelAnimationFrame(frame.current);
    };
  }, [schedule]);

  // --- The pointer --------------------------------------------------------------

  const pointIn = (event: { clientX: number; clientY: number }): { x: number; y: number } => {
    const box = scrollerRef.current!.getBoundingClientRect();
    return { x: (event.clientX - box.left) / session.view.zoom, y: (event.clientY - box.top) / session.view.zoom };
  };

  /** Not on the scroll bars. */
  const isInside = (x: number, y: number): boolean => x * zoom < scrollerRef.current!.clientWidth && y * zoom < scrollerRef.current!.clientHeight;

  const focusInput = (): void => inputRef.current?.focus({ preventScroll: true });

  const setOverlay = (changes: Partial<typeof NO_OVERLAY>): void => {
    dragOverlay.current = { ...NO_OVERLAY, ...changes };
    schedule();
  };

  /** Scrolls while a drag is held past the edge of the cells. */
  const autoScroll = (): void => {
    const held = drag.current;
    const scroller = scrollerRef.current;
    if (!held || !scroller) return;
    if (held.scroll && held.moved) {
      const view = geometry();
      const beyond = (at: number, low: number, high: number): number => (at < low ? at - low : at > high ? at - high : 0);
      const speed = (distance: number): number => Math.sign(distance) * Math.min(60, Math.abs(distance) * 0.4 + 2);
      const dx = held.scroll === 'row' ? 0 : beyond(held.x, HEADER_WIDTH + (view.scrollX > 0 ? view.frozenWidth : 0), view.width - 4);
      const dy = held.scroll === 'col' ? 0 : beyond(held.y, HEADER_HEIGHT + (view.scrollY > 0 ? view.frozenHeight : 0), view.height - 4);
      if (dx || dy) {
        const before = [scroller.scrollLeft, scroller.scrollTop];
        if (dx) scroller.scrollLeft += speed(dx * zoom);
        if (dy) scroller.scrollTop += speed(dy * zoom);
        if (before[0] !== scroller.scrollLeft || before[1] !== scroller.scrollTop) held.move(held.x, held.y);
      }
    }
    requestAnimationFrame(autoScroll);
  };

  const startDrag = (event: PointerEvent<HTMLDivElement>, scroll: Drag['scroll'], move: Drag['move'], end: Drag['end'] = () => {}): void => {
    const { x, y } = pointIn(event);
    drag.current = { move, end, scroll, x, y, startX: x, startY: y, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    requestAnimationFrame(autoScroll);
  };

  /** Clicking a header selects its line; dragging selects more. Used for references too. */
  const pickLines = (event: PointerEvent<HTMLDivElement>, axis: 'row' | 'col', line: number): void => {
    const at = (x: number, y: number): number => (axis === 'row' ? geometry().rowAt(y) : geometry().colAt(x));
    if (session.isPointing) {
      const { rows, cols } = session.sheet;
      const point = (to: number): void =>
        axis === 'row' ? session.pointAt({ row: line, col: 0 }, { row: to, col: cols - 1 }) : session.pointAt({ row: 0, col: line }, { row: rows - 1, col: to });
      point(line);
      startDrag(event, axis, (x, y) => point(at(x, y)));
      return;
    }
    session.commitEdit();
    const isLine = axis === 'row' ? isFullRows : isFullCols;
    const range = lastRange(session.selection);
    const [first, last] = session.selectedLines(axis);
    const { anchor } = session.selection;
    if (event.shiftKey) {
      session.selectLines(axis, anchor[axis], line);
      startDrag(event, axis, (x, y) => session.selectLines(axis, anchor[axis], at(x, y)));
    } else if (isLine(session.sheet, range) && !(isFullRows(session.sheet, range) && isFullCols(session.sheet, range)) && line >= first && line <= last && !event.ctrlKey && !event.metaKey) {
      let to = first;
      startDrag(event, axis, (x, y) => {
        if (!drag.current?.moved) return;
        to = geometry().boundaryAt(axis, x, y);
        setOverlay({ drop: { axis, line: to } });
      }, (moved) => {
        if (moved) session.moveLines(axis, first, last, to);
        else session.selectLines(axis, line, line);
      });
    } else {
      session.selectLines(axis, line, line, event.ctrlKey || event.metaKey ? 'add' : 'replace');
      const { ranges } = session.selection;
      const kept = ranges.length > 1;
      startDrag(event, axis, (x, y) => {
        if (kept) session.select({ ...session.selection, ranges: ranges.slice(0, -1) });
        session.selectLines(axis, line, at(x, y), kept ? 'add' : 'replace');
      });
    }
  };

  const resizeLine = (event: PointerEvent<HTMLDivElement>, axis: 'row' | 'col', line: number): void => {
    const view = geometry();
    const start = axis === 'row' ? view.rowY(line) : view.colX(line);
    const min = axis === 'row' ? 10 : 20;
    const { x: x0, y: y0 } = pointIn(event);
    const grip = start + (axis === 'row' ? view.rows : view.cols).size(line) - (axis === 'row' ? y0 : x0);
    let size = 0;
    startDrag(event, null, (x, y) => {
      if (!drag.current?.moved) return;
      size = Math.max(min, (axis === 'row' ? y : x) + grip - start);
      setOverlay({ resize: { axis, at: start + size } });
    }, (moved) => {
      if (!moved) return;
      const [first, last] = session.selectedLines(axis);
      const isSelected = (axis === 'row' ? isFullRows : isFullCols)(session.sheet, lastRange(session.selection)) && line >= first && line <= last;
      const all = axis === 'row' ? session.shape.rows : session.shape.cols;
      const indexes = isSelected ? Array.from({ length: last - first + 1 }, (_, i) => first + i).filter((i) => all.size(i) > 0) : [line];
      session.resizeLines(axis, indexes, size);
    });
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    pointerType.current = event.pointerType;
    setHover(null);
    const { x, y } = pointIn(event);
    // Leave the scroll bars and the "add rows" button alone.
    if (!isInside(x, y) || event.button !== 0 || (event.target as Element).closest('.ns-add-rows')) return;
    if (event.pointerType === 'touch') return;
    event.preventDefault();
    focusInput();
    const view = geometry();
    const hit = view.hit(x, y);
    if (hit.zone === 'corner') {
      session.commitEdit();
      session.select({ ...selectCell({ row: 0, col: 0 }), focus: { row: session.sheet.rows - 1, col: session.sheet.cols - 1 }, ranges: [{ r1: 0, c1: 0, r2: session.sheet.rows - 1, c2: session.sheet.cols - 1 }] });
      return;
    }
    if (hit.zone !== 'cell') {
      const axis = hit.zone === 'rowHeader' ? 'row' : 'col';
      if (hit.unhide) session.showLines(axis, ...hit.unhide);
      else if (hit.resize !== null) resizeLine(event, axis, hit.resize);
      else pickLines(event, axis, axis === 'row' ? hit.row : hit.col);
      return;
    }
    const pos = { row: hit.row, col: hit.col };
    if (session.isPointing) {
      session.pointAt(pos, pos);
      startDrag(event, 'both', (px, py) => session.pointAt(pos, geometry().posAt(px, py)));
      return;
    }
    if (!session.commitEdit()) return;
    if (session.roller && !event.shiftKey) {
      session.selectCell(pos);
      startDrag(event, 'both', (px, py) => session.extendTo(geometry().posAt(px, py)), () => paintFormat(session));
      return;
    }
    const part = pressedPart(view, x, y);
    if (part && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      pressPart(part);
      return;
    }
    const range = lastRange(session.selection);
    if (hit.fillHandle) {
      let target = range;
      startDrag(event, 'both', (px, py) => {
        target = fillTarget(range, geometry().posAt(px, py));
        setOverlay({ target });
      }, () => session.fill(range, target, event.ctrlKey || event.metaKey));
      return;
    }
    if (hit.edge && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      const grab = { row: Math.max(range.r1, Math.min(range.r2, pos.row)), col: Math.max(range.c1, Math.min(range.c2, pos.col)) };
      let to = { row: range.r1, col: range.c1 };
      startDrag(event, 'both', (px, py) => {
        if (!drag.current?.moved) return;
        const { row, col } = geometry().posAt(px, py);
        const { rows, cols } = session.sheet;
        to = {
          row: Math.max(0, Math.min(rows - 1 - range.r2 + range.r1, row - grab.row + range.r1)),
          col: Math.max(0, Math.min(cols - 1 - range.c2 + range.c1, col - grab.col + range.c1)),
        };
        setOverlay({ target: { r1: to.row, c1: to.col, r2: to.row + range.r2 - range.r1, c2: to.col + range.c2 - range.c1 } });
      }, (moved) => {
        if (moved) session.moveCells(range, to);
        else session.selectCell(pos);
      });
      return;
    }
    if (event.shiftKey) session.extendTo(pos);
    else if (event.ctrlKey || event.metaKey) session.addRange(pos);
    else session.selectCell(pos);
    startDrag(event, 'both', (px, py) => {
      const to = geometry().posAt(px, py);
      const { focus } = session.selection;
      if (to.row !== focus.row || to.col !== focus.col) session.extendTo(to);
    });
  };

  const pressedPart = (view: GridGeometry, x: number, y: number): CellPart | null => {
    const part = partOf(view, view.rowAt(y), view.colAt(x));
    return part && x >= part.rect.x - 1 && x <= part.rect.x + part.rect.width + 1 && y >= part.rect.y - 1 && y <= part.rect.y + part.rect.height + 1 ? part : null;
  };

  const pressPart = (part: CellPart): void => {
    session.selectCell(part);
    if (part.kind === 'checkbox') toggleCheckboxes(session);
    else onPart(part);
  };

  const cursorFor = (hit: Hit, part: CellPart | null): string => {
    if (session.roller && hit.zone === 'cell') return 'copy';
    if (part && !session.isPointing) return 'pointer';
    if (hit.unhide) return 'pointer';
    if (hit.resize !== null) return hit.zone === 'rowHeader' ? 'row-resize' : 'col-resize';
    if (hit.zone === 'cell') return session.isPointing ? 'cell' : hit.fillHandle ? 'crosshair' : hit.edge && !session.edit ? 'grab' : 'cell';
    return 'default';
  };

  /** What to say about a cell under the pointer: an error, a note or a value that breaks its rule. */
  const cardFor = (row: number, col: number): { title: string; lines: string[]; isProblem: boolean } | null => {
    const value = session.engine.value(session.activeSheetId, row, col);
    const cell = session.sheet.cells.get(cellKey(row, col));
    if (isError(value)) {
      const { title, cause, cameFrom, advice } = explainError(value, { sheetId: session.activeSheetId, row, col });
      return { title, isProblem: true, lines: [cause, ...(cameFrom ? [`The error started in ${cameFrom}.`] : []), advice, ...(cell?.note ? [`Note: ${cell.note}`] : [])] };
    }
    const refused = cell?.rule && inputProblem(session.engine, session.activeSheetId, row, col, cell.rule, value, cell.style?.numberFormat);
    if (refused) return { title: 'Check this value', isProblem: true, lines: [refused] };
    return cell?.note === undefined ? null : { title: 'Note', isProblem: false, lines: [cell.note] };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const { x, y } = pointIn(event);
    const held = drag.current;
    if (held) {
      held.x = x;
      held.y = y;
      held.moved ||= Math.hypot(x - held.startX, y - held.startY) > 3;
      held.move(x, y);
      return;
    }
    if (event.pointerType === 'touch') return;
    const scroller = event.currentTarget;
    const inside = isInside(x, y);
    const view = geometry();
    const hit = view.hit(x, y);
    scroller.style.cursor = inside ? cursorFor(hit, hit.zone === 'cell' ? pressedPart(view, x, y) : null) : 'default';
    const { r1: row, c1: col } = session.cellRange(hit);
    if (!inside || hit.zone !== 'cell' || session.edit || !cardFor(row, col)) setHover(null);
    else if (hover?.row !== row || hover.col !== col) {
      const rect = view.rangeRect(session.cellRange(hit));
      const right = (rect.x + rect.width) * zoom + 6;
      const { clientWidth, clientHeight } = scroller;
      setHover({ row, col, x: right + PROBLEM_WIDTH > clientWidth ? rect.x * zoom - PROBLEM_WIDTH - 6 : right, y: Math.max(0, Math.min(rect.y * zoom, clientHeight - 130)) });
    }
  };

  const endDrag = (finished: boolean): void => {
    const held = drag.current;
    drag.current = null;
    if (!held) return;
    setOverlay({});
    if (finished) held.end(held.moved);
  };

  const onDoubleClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (pointerType.current === 'touch' || (event.target as Element).closest('.ns-add-rows')) return;
    const { x, y } = pointIn(event);
    if (!isInside(x, y)) return;
    const view = geometry();
    const hit = view.hit(x, y);
    if (hit.zone === 'cell' && pressedPart(view, x, y)) return;
    if (hit.resize !== null) {
      const axis = hit.zone === 'rowHeader' ? 'row' : 'col';
      const [first, last] = session.selectedLines(axis);
      const isSelected = (axis === 'row' ? isFullRows : isFullCols)(session.sheet, lastRange(session.selection)) && hit.resize >= first && hit.resize <= last;
      fitLines(session, axis, isSelected ? Array.from({ length: last - first + 1 }, (_, i) => first + i) : [hit.resize]);
    } else if (hit.fillHandle) session.autoFill();
    else if (hit.zone === 'cell' && !session.edit) session.beginEdit(null);
  };

  /** Touch: a tap selects, and a second tap on the same cell edits it. Dragging scrolls. */
  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (pointerType.current !== 'touch' || (event.target as Element).closest('.ns-add-rows')) return;
    const { x, y } = pointIn(event);
    const view = geometry();
    const hit = view.hit(x, y);
    const pos = { row: hit.row, col: hit.col };
    if (hit.zone === 'cell' && session.isPointing) {
      session.pointAt(pos, pos);
      return;
    }
    const wasEditing = session.edit !== null;
    if (!session.commitEdit()) return;
    const part = hit.zone === 'cell' ? pressedPart(view, x, y) : null;
    if (hit.unhide) session.showLines(hit.zone === 'rowHeader' ? 'row' : 'col', ...hit.unhide);
    else if (hit.zone === 'rowHeader') session.selectLines('row', hit.row, hit.row);
    else if (hit.zone === 'colHeader') session.selectLines('col', hit.col, hit.col);
    else if (part && !session.roller) pressPart(part);
    else if (hit.zone === 'cell') {
      if (session.roller) {
        session.selectCell(pos);
        paintFormat(session);
      } else if (!wasEditing && contains(session.cellRange(session.selection.active), pos.row, pos.col) && !session.hasMany) {
        session.beginEdit(null);
        focusInput();
      } else session.selectCell(pos);
    }
  };

  const onContextMenu = (event: MouseEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const { x, y } = pointIn(event);
    const hit = geometry().hit(x, y);
    session.commitEdit();
    if (hit.zone === 'rowHeader' || hit.zone === 'colHeader') {
      const axis = hit.zone === 'rowHeader' ? 'row' : 'col';
      const line = axis === 'row' ? hit.row : hit.col;
      const [first, last] = session.selectedLines(axis);
      const isLine = (axis === 'row' ? isFullRows : isFullCols)(session.sheet, lastRange(session.selection));
      if (!isLine || line < first || line > last) session.selectLines(axis, line, line);
    } else if (hit.zone === 'cell' && !session.selection.ranges.some((range) => contains(range, hit.row, hit.col))) {
      session.selectCell({ row: hit.row, col: hit.col });
    }
    onContext(event.clientX, event.clientY);
  };

  // --- What is on the page ----------------------------------------------------------

  const { rows, cols } = session.shape;
  const isEditingHere = edit !== null && edit.source === 'cell' && edit.sheetId === sheet.id;
  const card = hover && !edit ? cardFor(hover.row, hover.col) : null;
  const activeCell = sheet.cells.get(cellKey(active.row, active.col));
  const formula = session.textAt(active.row, active.col);

  return (
    <div ref={rootRef} className="ns-grid">
      <canvas ref={canvasRef} aria-hidden="true" />
      <div
        ref={scrollerRef}
        className="ns-scroller"
        tabIndex={-1}
        onScroll={(event) => {
          const { scrollLeft: left, scrollTop: top } = event.currentTarget;
          scrolls.current.set(session.activeSheetId, { left, top });
          setHover(null);
          // Drawing now, not in the next frame, keeps the cells level with the scroll bar.
          cancelAnimationFrame(frame.current);
          paint();
        }}
        // Pressing a cell must not take the focus, and the phone keyboard, away from what is being typed.
        onMouseDown={(event) => {
          const { x, y } = pointIn(event);
          if (isInside(x, y)) event.preventDefault();
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => endDrag(true)}
        onPointerCancel={() => endDrag(false)}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={onDoubleClick}
        onClick={onClick}
        onContextMenu={onContextMenu}
      >
        <div style={{ width: (HEADER_WIDTH + cols.total + (isFixed ? 0 : COL_WIDTH / 2)) * zoom, height: (HEADER_HEIGHT + rows.total) * zoom + (isFixed ? 0 : 44), position: 'relative' }}>
          {sheet.rows < MAX_SHEET_ROWS && !isFixed ? (
            <div className="ns-add-rows" style={{ top: (HEADER_HEIGHT + rows.total) * zoom }}>
              <button type="button" onClick={() => session.addRows(1000)}>Add 1,000 rows</button>
            </div>
          ) : null}
          <ChartLayer session={session} {...charts} />
        </div>
      </div>
      {/* The menu key opens the menu where the keyboard is: at the active cell. */}
      <div
        className="ns-editor-layer"
        style={{ top: HEADER_HEIGHT * zoom, left: HEADER_WIDTH * zoom }}
        onContextMenu={(event) => {
          if (session.edit) return;
          event.preventDefault();
          const box = editorRef.current!.getBoundingClientRect();
          onContext(box.left + 12, box.bottom);
        }}
      >
        <FormulaText
          session={session}
          source="cell"
          inputRef={inputRef}
          boxRef={editorRef}
          label={`Cell ${cellName(active.row, active.col)}`}
          className={`ns-editor${isEditingHere || (edit && edit.sheetId === sheet.id) ? '' : ' ns-editor-idle'}`}
          onKeyDown={onKeyDown}
        />
      </div>
      {card && hover ? (
        <div role="tooltip" className={`ns-problem${card.isProblem ? '' : ' ns-note'}`} style={{ left: hover.x, top: hover.y, width: PROBLEM_WIDTH }}>
          <strong>{card.title}</strong>
          {card.lines.map((line) => <p key={line}>{line}</p>)}
        </div>
      ) : null}
      {activeCell?.link && !edit && !session.hasMany ? <LinkCard session={session} link={activeCell.link} place={geometry} onEdit={onEditLink} /> : null}
      <div className="ns-hidden">
        <div role="grid" aria-label={sheet.name} aria-rowcount={sheet.rows} aria-colcount={sheet.cols}>
          <div role="row" aria-rowindex={active.row + 1}>
            <div role="gridcell" aria-colindex={active.col + 1} aria-selected="true">
              {session.shownAt(active.row, active.col)}
              {formula.startsWith('=') ? <span>{formula}</span> : null}
            </div>
          </div>
        </div>
        <div aria-live="polite">{edit ? '' : describe(session, active)}</div>
      </div>
    </div>
  );
}
