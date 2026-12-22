/** A small sheet for a lesson page: cells, a formula bar and, if wanted, the steps of a lesson. Nothing is saved. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { findLesson } from '../../lib/sheets/lessons';
import { lessonWorkbook } from '../../lib/sheets/lessons/build';
import type { Entries } from '../../lib/sheets/lessons/build';
import { LessonRun } from '../../lib/sheets/lessons/run';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../lib/sheets/layout';
import { Session } from '../../lib/sheets/session';
import type { PasteMode } from '../../lib/sheets/session';
import { matchShortcut } from '../../lib/sheets/shortcuts';
import { isAction } from './actions';
import type { ActionId, App } from './actions';
import { copyToEvent, pasteData } from './clipboardActions';
import FormulaBar from './FormulaBar';
import FormulaHelp from './FormulaHelp';
import Grid from './Grid';
import type { GridHandle } from './Grid';
import { useGuide } from './Guide';
import { handleKey } from './keyboard';
import LessonPanel, { useLesson } from './LessonPanel';
import { useGuidedCells } from './useGuidedCells';
import { isMac, useSession } from './useSession';
import './sheets.css';

interface SheetEmbedProps {
  /** What a screen reader calls it. */
  title: string;
  /** Cells as typed: { A1: 'Time (s)', A2: 0.5, B2: '=A2^2' }. */
  cells?: Entries;
  rows?: number;
  cols?: number;
  /** Column widths in pixels, by letter. */
  widths?: Record<string, number>;
  /** Id of a lesson to follow here. Its own sheet is used when there are no `cells`. */
  lesson?: string;
}

/** Shortcuts that need no menu or panel. The browser keeps the others. */
const WORKS_HERE: readonly ActionId[] = ['undo', 'redo', 'clearContents', 'selectAll', 'bold', 'italic', 'underline', 'strike'].filter(isAction);
const nothing = (): void => {};

export default function SheetEmbed({ title, cells, rows = 8, cols = 5, widths, lesson: lessonId }: SheetEmbedProps) {
  const [round, setRound] = useState(0);
  const { session, run } = useMemo(() => {
    const lesson = findLesson(lessonId ?? null);
    const workbook = cells || !lesson ? lessonWorkbook(title, cells ?? {}, { rows, cols, widths, headings: [1] }) : lesson.workbook();
    const [sheet] = workbook.sheets;
    sheet.rows = rows;
    sheet.cols = cols;
    const made = new Session(workbook);
    return { session: made, run: lesson && new LessonRun(lesson, made) };
    // Only starting over makes a new sheet. The cells are new objects on each render of the page.
  }, [round, lessonId]);
  return <Embedded key={round} title={title} session={session} run={run} onReset={() => setRound(round + 1)} />;
}

function Embedded({ title, session, run, onReset }: { title: string; session: Session; run: LessonRun | null; onReset: () => void }) {
  useSession(session);
  useLesson(run);
  useEffect(() => run?.start(), [run]);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const gridRef = useRef<GridHandle | null>(null);
  const cellInput = useRef<HTMLTextAreaElement | null>(null);
  const cellBox = useRef<HTMLDivElement | null>(null);
  const barInput = useRef<HTMLTextAreaElement | null>(null);
  const nameInput = useRef<HTMLInputElement | null>(null);
  const pasteMode = useRef<PasteMode>('all');
  const guided = useGuidedCells(run, session);
  useGuide(rootRef, run?.phase === 'done' ? undefined : run?.step?.target);
  const { message, sheet } = session;

  const focusGrid = (): void => {
    if (window.matchMedia('(pointer: coarse)').matches) (document.activeElement as HTMLElement | null)?.blur();
    else cellInput.current?.focus({ preventScroll: true });
  };
  const isEditing = session.edit !== null;
  useEffect(() => {
    if (!isEditing && document.activeElement === barInput.current) focusGrid();
  }, [isEditing]);

  const app: App = {
    session, files: null, openMenu: nothing, openForm: nothing, openLinkForm: nothing, openNoteForm: nothing, openDialog: nothing, openPanel: nothing, openFind: nothing,
    openChoices: nothing, gridRoom: () => gridRef.current!.room(), showChart: nothing, openMenuBar: nothing, editTitle: nothing, focusCell: focusGrid,
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    // Tab moves between cells, so there has to be another way out of the sheet.
    if (event.key === 'Escape' && !session.edit) {
      rootRef.current?.focus();
      return;
    }
    const id = matchShortcut(event.nativeEvent, isMac());
    if (id && isAction(id) && !WORKS_HERE.includes(id) && id !== 'pasteValues') return;
    handleKey(session, event, {
      app,
      pageRows: () => gridRef.current?.pageRows() ?? 5,
      reveal: () => gridRef.current?.reveal(),
      scrollHome: () => gridRef.current?.scrollHome(),
      focusNameBox: () => nameInput.current?.focus(),
      pasteValuesNext: () => {
        pasteMode.current = 'values';
        setTimeout(() => { pasteMode.current = 'all'; }, 500);
      },
    });
  };

  const isInCells = (target: EventTarget): boolean => !session.edit && target === cellInput.current;
  return (
    <div
      ref={rootRef} className="nook-sheets ns-embed not-prose" role="group" aria-label={title} tabIndex={-1}
      onCopy={(event) => isInCells(event.target) && copyToEvent(session, event, false)}
      onCut={(event) => isInCells(event.target) && copyToEvent(session, event, true)}
      onPaste={(event) => {
        if (!isInCells(event.target)) return;
        event.preventDefault();
        pasteData(session, event.clipboardData.getData('text/html'), event.clipboardData.getData('text/plain'), pasteMode.current);
        pasteMode.current = 'all';
      }}
    >
      <FormulaBar session={session} nameRef={nameInput} inputRef={barInput} onKeyDown={onKeyDown} onLeave={focusGrid} />
      <div className="ns-main" style={{ height: HEADER_HEIGHT + Math.min(sheet.rows, 16) * ROW_HEIGHT + 14 }}>
        <Grid
          ref={gridRef} session={session} inputRef={cellInput} editorRef={cellBox} onKeyDown={onKeyDown} onContext={nothing} onPart={nothing} onEditLink={nothing}
          charts={{ onEdit: nothing, onMenu: nothing, onLeave: focusGrid }} guides={guided} isFixed
        />
      </div>
      <FormulaHelp session={session} anchor={() => (session.edit ? cellBox.current : null)} />
      {run
        ? <LessonPanel run={run} onRestart={onReset} onDone={focusGrid} />
        : (
          <div className="ns-embed-foot">
            <span role="status">{message ?? ''}</span>
            <button type="button" className="ns-button" onClick={onReset}><RotateCcw aria-hidden="true" size={14} /> Start over</button>
          </div>
        )}
    </div>
  );
}
