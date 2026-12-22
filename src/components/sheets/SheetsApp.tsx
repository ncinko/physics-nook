import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { CloudOff, GraduationCap, HardDrive, House, LoaderCircle, X } from 'lucide-react';
import { cellKey } from '../../lib/sheets/address';
import { findChart, pasteChart, removeChart } from '../../lib/sheets/chartActions';
import type { Chart } from '../../lib/sheets/chartTypes';
import { LESSONS } from '../../lib/sheets/lessons';
import type { PasteMode, Session } from '../../lib/sheets/session';
import { matchShortcut, worksAnywhere } from '../../lib/sheets/shortcuts';
import { choicesOf } from '../../lib/sheets/validation';
import { hasChoices, isAction, perform } from './actions';
import type { App, DialogName, PanelName } from './actions';
import type { CellPart } from './cellParts';
import { copyToEvent, pasteData } from './clipboardActions';
import ContextMenu from './ContextMenu';
import type { MenuRequest } from './ContextMenu';
import AppDialog from './dialogs';
import { Files } from './files';
import FindBox from './FindBox';
import { FilterForm, LinkForm, NoteForm } from './forms';
import FormulaBar from './FormulaBar';
import FormulaHelp from './FormulaHelp';
import Grid from './Grid';
import type { GridHandle } from './Grid';
import { handleKey } from './keyboard';
import { useGuide } from './Guide';
import LessonPanel, { useLesson } from './LessonPanel';
import MenuBar from './MenuBar';
import type { MenuBarHandle } from './MenuBar';
import { chartMenu, gridMenu } from './menus';
import SheetTabs from './SheetTabs';
import SidePanel from './panels';
import Toolbar from './Toolbar';
import { useGuidedCells } from './useGuidedCells';
import { isMac, useSession } from './useSession';
import './sheets.css';

export default function SheetsApp() {
  const [files] = useState(() => new Files());
  useSyncExternalStore(files.subscribe, () => files.version);
  useEffect(() => files.start(), [files]);
  const { session } = files;
  // Another workbook is another session, and starts with no open panels or dialogs.
  const count = useRef({ session, n: 0 });
  if (count.current.session !== session) count.current = { session, n: count.current.n + 1 };
  return session ? <Workbench key={count.current.n} session={session} files={files} /> : <div className="nook-sheets" aria-busy="true" />;
}

function SaveState({ files, onOpen }: { files: Files; onOpen: () => void }) {
  const { status } = files;
  if (status === 'new') return null;
  const [Icon, text] = { saving: [LoaderCircle, 'Saving…'], saved: [HardDrive, 'Saved on this device'], failed: [CloudOff, 'Not saved'] }[status] as [typeof HardDrive, string];
  return (
    <button type="button" className={`ns-saved${status === 'failed' ? ' ns-saved-failed' : ''}`} title="Where your work is saved" onClick={onOpen}>
      <Icon aria-hidden="true" size={15} />
      <span>{text}</span>
    </button>
  );
}

function Workbench({ session, files }: { session: Session; files: Files }) {
  useSession(session);
  const { lesson } = files;
  useLesson(lesson);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [showsLesson, setShowsLesson] = useState(true);
  const guided = useGuidedCells(showsLesson ? lesson : null, session);
  useGuide(rootRef, showsLesson && lesson?.phase !== 'done' ? lesson?.step?.target : undefined);
  const [menu, setMenu] = useState<MenuRequest | null>(null);
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [panel, setPanel] = useState<PanelName | null>(null);
  const [find, setFind] = useState<'find' | 'replace' | null>(null);
  const gridRef = useRef<GridHandle | null>(null);
  const menuBar = useRef<MenuBarHandle | null>(null);
  const cellInput = useRef<HTMLTextAreaElement | null>(null);
  const cellBox = useRef<HTMLDivElement | null>(null);
  const barInput = useRef<HTMLTextAreaElement | null>(null);
  const nameInput = useRef<HTMLInputElement | null>(null);
  const titleInput = useRef<HTMLInputElement | null>(null);
  const pasteMode = useRef<PasteMode>('all');
  const copiedChart = useRef<{ chart: Chart; sheetId: string } | null>(null);
  const { edit, message, workbook } = session;

  /** Typing goes to the grid again. On a touch screen that would bring up the keyboard, so there it goes nowhere. */
  const focusGrid = useCallback((): void => {
    if (window.matchMedia('(pointer: coarse)').matches) (document.activeElement as HTMLElement | null)?.blur();
    else cellInput.current?.focus({ preventScroll: true });
  }, []);

  useEffect(focusGrid, [focusGrid]);

  // Once an entry in the formula bar is finished, the keyboard belongs to the grid.
  const isEditing = edit !== null;
  useEffect(() => {
    if (!isEditing && (document.activeElement === barInput.current || document.activeElement === cellInput.current)) focusGrid();
  }, [isEditing, focusGrid]);

  const openForm: App['openForm'] = (label, content) => {
    const { x, y } = gridRef.current!.below(session.selection.active);
    setMenu({ label, x, y: y + 2, isForm: true, items: [{ key: label, custom: content }] });
  };

  const app: App = {
    session,
    files,
    openMenu: setMenu,
    openForm,
    openLinkForm: () => openForm('Link', (close) => <LinkForm session={session} close={close} />),
    openNoteForm: () => openForm('Note', (close) => <NoteForm session={session} close={close} />),
    openDialog: setDialog,
    openPanel: setPanel,
    openFind: (replace) => setFind(replace ? 'replace' : 'find'),
    openChoices: () => {
      const { row, col } = session.selection.active;
      const kind = hasChoices(session);
      if (kind === 'filter') openForm('Filter', (close) => <FilterForm session={session} col={col} close={close} />);
      else if (kind === 'list') {
        const rule = session.sheet.cells.get(cellKey(row, col))!.rule!;
        const now = session.shownAt(row, col);
        const { x, y } = gridRef.current!.below({ row, col });
        const choices = choicesOf(session.engine, session.activeSheetId, rule);
        setMenu({
          label: 'Choices', x, y,
          items: choices.length
            ? choices.map((choice) => ({
              label: choice, checked: choice === now,
              onSelect: () => {
                session.beginEdit(choice);
                session.commitEdit();
              },
            }))
            : [{ heading: 'This list is empty' }],
        });
      } else session.say('This cell has no filter or list.');
    },
    gridRoom: () => gridRef.current!.room(),
    showChart: () => gridRef.current?.revealChart(),
    openMenuBar: (index) => menuBar.current?.open(index),
    editTitle: () => titleInput.current?.focus(),
    focusCell: () => cellInput.current?.focus({ preventScroll: true }),
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void =>
    handleKey(session, event, {
      app,
      pageRows: () => gridRef.current?.pageRows() ?? 20,
      reveal: () => gridRef.current?.reveal(),
      scrollHome: () => gridRef.current?.scrollHome(),
      focusNameBox: () => nameInput.current?.focus(),
      pasteValuesNext: () => {
        pasteMode.current = 'values';
        // Forgotten if the browser does not paste, so the next Ctrl+V is an ordinary one.
        setTimeout(() => { pasteMode.current = 'all'; }, 500);
      },
    });

  /** Keys that work wherever the focus is, such as Ctrl+P. */
  const onAnyKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || dialog || (event.target as Element).closest('dialog')) return;
    const id = matchShortcut(event.nativeEvent, isMac());
    if (!id || !isAction(id)) return;
    const isOnChart = (event.target as Element).classList.contains('ns-chart') && (id === 'undo' || id === 'redo');
    if (!(worksAnywhere(id) || id.startsWith('menu') || isOnChart)) return;
    event.preventDefault();
    perform(app, id, 'shortcut');
  };

  const onCopy = (event: ClipboardEvent, cut: boolean): void => {
    const chart = document.activeElement?.classList.contains('ns-chart') ? findChart(session, session.chartId) : null;
    if (chart) {
      event.preventDefault();
      copiedChart.current = { chart, sheetId: session.activeSheetId };
      event.clipboardData.setData('text/html', `<meta name="nook-chart" content="${chart.id}">`);
      if (cut) {
        removeChart(session, chart.id);
        focusGrid();
      }
      return;
    }
    if (session.edit || event.target !== cellInput.current) return;
    copyToEvent(session, event, cut);
  };

  const onPaste = (event: ClipboardEvent): void => {
    const copied = copiedChart.current;
    const isOnChart = document.activeElement?.classList.contains('ns-chart') === true;
    if (copied && !session.edit && (isOnChart || event.target === cellInput.current) && event.clipboardData.getData('text/html').includes(copied.chart.id)) {
      event.preventDefault();
      pasteChart(session, copied.chart, copied.sheetId);
      gridRef.current?.revealChart();
      return;
    }
    if (session.edit || event.target !== cellInput.current) return;
    event.preventDefault();
    const mode = pasteMode.current;
    pasteMode.current = 'all';
    pasteData(session, event.clipboardData.getData('text/html'), event.clipboardData.getData('text/plain'), mode);
    gridRef.current?.reveal();
  };

  const onPart = (part: CellPart): void => {
    if (part.kind !== 'checkbox') app.openChoices();
  };

  return (
    <div ref={rootRef} className="nook-sheets" onKeyDown={onAnyKey} onCopy={(event) => onCopy(event, false)} onCut={(event) => onCopy(event, true)} onPaste={onPaste}>
      <header className="ns-top">
        <a href="/" className="ns-icon" aria-label="Physics Nook home" title="Physics Nook home"><House aria-hidden="true" size={18} /></a>
        <input
          key={workbook.title}
          ref={titleInput}
          className="ns-title"
          defaultValue={workbook.title}
          aria-label="Spreadsheet name"
          spellCheck={false}
          size={Math.max(12, workbook.title.length)}
          onFocus={(event) => {
            session.commitEdit();
            event.target.select();
          }}
          onBlur={(event) => {
            session.setTitle(event.target.value);
            event.target.value = session.workbook.title;
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            event.preventDefault();
            if (event.key === 'Escape') event.currentTarget.value = workbook.title;
            focusGrid();
          }}
        />
        <SaveState files={files} onOpen={() => setDialog('saving')} />
        {lesson && !showsLesson ? <button type="button" className="ns-button ns-lesson-open" onClick={() => setShowsLesson(true)}><GraduationCap aria-hidden="true" size={16} /> Lesson</button> : null}
        <MenuBar
          ref={menuBar} app={app} openName={menu?.label ?? null}
          onClose={() => {
            setMenu(null);
            focusGrid();
          }}
        />
      </header>
      <Toolbar app={app} />
      {session.view.formulaBar ? (
        <FormulaBar
          session={session}
          nameRef={nameInput}
          inputRef={barInput}
          onKeyDown={onKeyDown}
          onLeave={() => {
            focusGrid();
            gridRef.current?.reveal();
          }}
        />
      ) : null}
      <div className="ns-main">
        {lesson && showsLesson ? (
          <LessonPanel
            run={lesson} onDone={focusGrid} onRestart={() => void files.restartLesson()} onUseSample={lesson.lesson.runId ? () => void files.useSample() : undefined}
            onHide={() => {
              setShowsLesson(false);
              focusGrid();
            }}
            nextLesson={LESSONS[LESSONS.findIndex(({ id }) => id === lesson.lesson.id) + 1]} onOpenLesson={(id) => void files.openLesson(id)} onKeep={() => void files.copy()}
          />
        ) : null}
        <Grid
          ref={gridRef} session={session} inputRef={cellInput} editorRef={cellBox} onKeyDown={onKeyDown}
          onContext={(x, y) => setMenu({ label: 'Cell actions', x, y, items: gridMenu(app) })}
          onPart={onPart} onEditLink={app.openLinkForm} guides={guided}
          charts={{
            onEdit: () => perform(app, 'editChart'),
            onMenu: (x, y, anchor) => setMenu({ label: 'Chart actions', x, y, anchor, items: chartMenu(app) }),
            onLeave: focusGrid,
          }}
        />
        {find ? (
          <FindBox
            session={session} withReplace={find === 'replace'} onReplace={() => setFind('replace')} onMove={() => gridRef.current?.reveal()}
            onClose={() => {
              setFind(null);
              focusGrid();
            }}
          />
        ) : null}
        {panel ? (
          <SidePanel
            key={panel} name={panel} app={app}
            onClose={() => {
              setPanel(null);
              focusGrid();
            }}
          />
        ) : null}
      </div>
      <SheetTabs session={session} onMenu={setMenu} onDone={focusGrid} />
      <FormulaHelp session={session} anchor={() => (edit?.sheetId === session.activeSheetId ? cellBox.current : null)} />
      {message ? (
        <div role="alert" className="ns-message">
          <span>{message}</span>
          <button type="button" className="ns-icon" aria-label="Dismiss" onClick={() => { session.say(null); focusGrid(); }}>
            <X aria-hidden="true" size={16} />
          </button>
        </div>
      ) : null}
      {menu ? (
        <ContextMenu
          key={`${menu.label}-${menu.x}-${menu.y}`}
          {...menu}
          onClose={(refocus) => {
            setMenu(null);
            if (refocus) focusGrid();
          }}
        />
      ) : null}
      {dialog ? (
        <AppDialog
          name={dialog} app={app}
          onClose={() => {
            setDialog(null);
            focusGrid();
          }}
        />
      ) : null}
    </div>
  );
}
