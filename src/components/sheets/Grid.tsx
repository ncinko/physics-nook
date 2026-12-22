import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent, Ref, RefObject } from 'react';
import { cellName, contains } from '../../lib/sheets/address';
import type { CellPos, CellRange } from '../../lib/sheets/address';
import { coloredRefs } from '../../lib/sheets/formulaAssist';
import { COL_WIDTH, HEADER_HEIGHT, HEADER_WIDTH, ROW_HEIGHT } from '../../lib/sheets/layout';
import { refRange } from '../../lib/sheets/rewrite';
import { isFullCols, isFullRows, lastRange, selectCell } from '../../lib/sheets/selection';
import type { Session } from '../../lib/sheets/session';
import { explainError, isError } from '../../lib/sheets/values';
import { MAX_SHEET_ROWS } from '../../lib/sheets/workbook';
import { onThemeChange } from '../shared/themeColors';
import type { MenuRequest } from './ContextMenu';
import FormulaText from './FormulaText';
import { fitLines } from './fitLines';
import { gridMenu } from './gridMenus';
import { GridGeometry } from './gridGeometry';
import type { Hit } from './gridGeometry';
import { paintGrid, readTheme } from './gridPainter';
import type { GridTheme, Overlay } from './gridPainter';

export interface GridHandle {
  /** Back to the first rows and columns after the frozen ones. */
  scrollHome: () => void;
  pageRows: () => number;
  reveal: () => void;
}

interface GridProps {
  session: Session;
  ref: Ref<GridHandle>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  editorRef: RefObject<HTMLDivElement | null>;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onMenu: (request: MenuRequest) => void;
}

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
  return `${cellName(row, col)}, ${session.shownAt(row, col) || 'empty'}${problem}${formula}`;
};

export default function Grid({ session, ref, inputRef, editorRef, onKeyDown, onMenu }: GridProps) {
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

  const geometry = useCallback((): GridGeometry => {
    const scroller = scrollerRef.current!;
    return new GridGeometry(session, scroller.clientWidth, scroller.clientHeight, scroller.scrollLeft, scroller.scrollTop);
  }, [session]);

  const paint = useCallback((): void => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !rootRef.current) return;
    const view = geometry();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(view.width * ratio);
    const height = Math.round(view.height * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${view.width}px`;
      canvas.style.height = `${view.height}px`;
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
    paintGrid(ctx, view, theme.current, { ...dragOverlay.current, outlines, clip: clip?.sheetId === shown.id ? clip.range : null }, ratio);

    const editor = editorRef.current;
    if (editor) {
      const at = editing?.sheetId === shown.id ? editing : session.selection.active;
      const rect = view.cellRect(at.row, at.col);
      editor.style.left = `${rect.x - HEADER_WIDTH - 1}px`;
      editor.style.top = `${rect.y - HEADER_HEIGHT - 1}px`;
      editor.style.minWidth = `${rect.width + 1}px`;
      editor.style.minHeight = `${rect.height + 1}px`;
      editor.style.maxWidth = `${Math.max(rect.width + 1, view.width - rect.x - 4)}px`;
    }
  }, [editorRef, geometry, session]);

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
    if (!isFullRows(session.sheet, range) || session.edit) scroller.scrollLeft = left;
    if (!isFullCols(session.sheet, range) || session.edit) scroller.scrollTop = top;
  }, [geometry, session]);

  useImperativeHandle(ref, () => ({
    scrollHome: () => scrollerRef.current?.scrollTo(0, 0),
    pageRows: () => Math.max(1, Math.floor((scrollerRef.current!.clientHeight - HEADER_HEIGHT - geometry().frozenHeight) / ROW_HEIGHT) - 1),
    // After React has given a longer sheet its new height.
    reveal: () => requestAnimationFrame(() => {
      const { selection: now } = session;
      const extending = now.focus.row !== now.active.row || now.focus.col !== now.active.col;
      const inside = now.active.row !== now.anchor.row || now.active.col !== now.anchor.col;
      reveal(session.edit?.point?.focus ?? (extending && !inside ? now.focus : now.active));
    }),
  }), [geometry, reveal, session]);

  // Every change draws the grid again, once per frame.
  useLayoutEffect(schedule);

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
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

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
        if (dx) scroller.scrollLeft += speed(dx);
        if (dy) scroller.scrollTop += speed(dy);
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
    const scroller = event.currentTarget;
    const { x, y } = pointIn(event);
    // Leave the scroll bars and the "add rows" button alone.
    if (x >= scroller.clientWidth || y >= scroller.clientHeight || event.button !== 0 || (event.target as Element).closest('.ns-add-rows')) return;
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
    session.commitEdit();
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

  const cursorFor = (hit: Hit): string => {
    if (hit.unhide) return 'pointer';
    if (hit.resize !== null) return hit.zone === 'rowHeader' ? 'row-resize' : 'col-resize';
    if (hit.zone === 'cell') return session.isPointing ? 'cell' : hit.fillHandle ? 'crosshair' : hit.edge && !session.edit ? 'grab' : 'cell';
    return 'default';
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
    const inside = x < scroller.clientWidth && y < scroller.clientHeight;
    const view = geometry();
    const hit = view.hit(x, y);
    scroller.style.cursor = inside ? cursorFor(hit) : 'default';
    const { row, col } = hit;
    const isProblem = inside && hit.zone === 'cell' && !session.edit && isError(session.engine.value(session.activeSheetId, row, col));
    if (!isProblem) setHover(null);
    else if (hover?.row !== row || hover.col !== col) {
      const rect = view.cellRect(row, col);
      const right = rect.x + rect.width + 6;
      setHover({ row, col, x: right + PROBLEM_WIDTH > view.width ? rect.x - PROBLEM_WIDTH - 6 : right, y: Math.max(0, Math.min(rect.y, view.height - 130)) });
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
    if (x >= event.currentTarget.clientWidth || y >= event.currentTarget.clientHeight) return;
    const hit = geometry().hit(x, y);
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
    const hit = geometry().hit(x, y);
    const pos = { row: hit.row, col: hit.col };
    if (hit.zone === 'cell' && session.isPointing) {
      session.pointAt(pos, pos);
      return;
    }
    const wasEditing = session.edit !== null;
    session.commitEdit();
    if (hit.unhide) session.showLines(hit.zone === 'rowHeader' ? 'row' : 'col', ...hit.unhide);
    else if (hit.zone === 'rowHeader') session.selectLines('row', hit.row, hit.row);
    else if (hit.zone === 'colHeader') session.selectLines('col', hit.col, hit.col);
    else if (hit.zone === 'cell') {
      const now = session.selection.active;
      if (!wasEditing && now.row === pos.row && now.col === pos.col && session.selection.ranges.length === 1) {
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
    onMenu({ label: 'Cell actions', x: event.clientX, y: event.clientY, items: gridMenu(session) });
  };

  // --- What is on the page ----------------------------------------------------------

  const { rows, cols } = session.shape;
  const isEditingHere = edit !== null && edit.source === 'cell' && edit.sheetId === sheet.id;
  const problem = hover && session.engine.value(sheet.id, hover.row, hover.col);
  const explained = problem && isError(problem) ? explainError(problem, { sheetId: sheet.id, row: hover.row, col: hover.col }) : null;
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
          if (x < event.currentTarget.clientWidth && y < event.currentTarget.clientHeight) event.preventDefault();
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
        <div style={{ width: HEADER_WIDTH + cols.total + COL_WIDTH / 2, height: HEADER_HEIGHT + rows.total + 44, position: 'relative' }}>
          {sheet.rows < MAX_SHEET_ROWS ? (
            <div className="ns-add-rows" style={{ top: HEADER_HEIGHT + rows.total }}>
              <button type="button" onClick={() => session.addRows(1000)}>Add 1,000 rows</button>
            </div>
          ) : null}
        </div>
      </div>
      {/* The menu key opens the menu where the keyboard is: at the active cell. */}
      <div
        className="ns-editor-layer"
        onContextMenu={(event) => {
          if (session.edit) return;
          event.preventDefault();
          const box = editorRef.current!.getBoundingClientRect();
          onMenu({ label: 'Cell actions', x: box.left + 12, y: box.bottom, items: gridMenu(session) });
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
      {explained && hover ? (
        <div role="tooltip" className="ns-problem" style={{ left: hover.x, top: hover.y, width: PROBLEM_WIDTH }}>
          <strong>{explained.title}</strong>
          <p>{explained.cause}</p>
          {explained.cameFrom ? <p>The error started in {explained.cameFrom}.</p> : null}
          <p>{explained.advice}</p>
        </div>
      ) : null}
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
