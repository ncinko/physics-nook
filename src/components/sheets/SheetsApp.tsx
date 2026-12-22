import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { House, Keyboard, Redo2, Undo2, X } from 'lucide-react';
import type { PasteMode } from '../../lib/sheets/session';
import { Session } from '../../lib/sheets/session';
import { shortcutLabel } from '../../lib/sheets/shortcuts';
import { pasteData } from './clipboardActions';
import ContextMenu from './ContextMenu';
import type { MenuRequest } from './ContextMenu';
import FormulaBar from './FormulaBar';
import FormulaHelp from './FormulaHelp';
import Grid from './Grid';
import type { GridHandle } from './Grid';
import { handleKey } from './keyboard';
import SheetTabs from './SheetTabs';
import ShortcutList from './ShortcutList';
import { isMac, useSession } from './useSession';
import './sheets.css';

export default function SheetsApp() {
  const [session] = useState(() => new Session());
  useSession(session);
  const [menu, setMenu] = useState<MenuRequest | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const gridRef = useRef<GridHandle | null>(null);
  const cellInput = useRef<HTMLTextAreaElement | null>(null);
  const cellBox = useRef<HTMLDivElement | null>(null);
  const barInput = useRef<HTMLTextAreaElement | null>(null);
  const nameInput = useRef<HTMLInputElement | null>(null);
  const pasteMode = useRef<PasteMode>('all');
  const { edit, message, workbook } = session;
  const mac = isMac();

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

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent): void => {
      if (session.canUndo) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [session]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void =>
    handleKey(session, event, {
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

  const onCopy = (event: ClipboardEvent, cut: boolean): void => {
    if (session.edit || event.target !== cellInput.current) return;
    event.preventDefault();
    const data = session.copy(cut);
    if (!data) return;
    event.clipboardData.setData('text/plain', data.text);
    event.clipboardData.setData('text/html', data.html);
  };

  const onPaste = (event: ClipboardEvent): void => {
    if (session.edit || event.target !== cellInput.current) return;
    event.preventDefault();
    const mode = pasteMode.current;
    pasteMode.current = 'all';
    pasteData(session, event.clipboardData.getData('text/html'), event.clipboardData.getData('text/plain'), mode);
    gridRef.current?.reveal();
  };

  const history = (step: 'undo' | 'redo'): void => {
    session[step]();
    focusGrid();
    gridRef.current?.reveal();
  };

  return (
    <div className="nook-sheets" onCopy={(event) => onCopy(event, false)} onCut={(event) => onCopy(event, true)} onPaste={onPaste}>
      <header className="ns-top">
        <a href="/" className="ns-icon" aria-label="Physics Nook home" title="Physics Nook home"><House aria-hidden="true" size={18} /></a>
        <input
          key={workbook.title}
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
        <div className="ns-tools" role="toolbar" aria-label="Actions">
          <button type="button" className="ns-icon" disabled={!session.canUndo} aria-label="Undo" title={`Undo (${shortcutLabel('undo', mac)})`} onClick={() => history('undo')}>
            <Undo2 aria-hidden="true" size={18} />
          </button>
          <button type="button" className="ns-icon" disabled={!session.canRedo} aria-label="Redo" title={`Redo (${shortcutLabel('redo', mac)})`} onClick={() => history('redo')}>
            <Redo2 aria-hidden="true" size={18} />
          </button>
          <button type="button" className="ns-icon" aria-label="Keyboard shortcuts" title="Keyboard shortcuts" onClick={() => setShowShortcuts(true)}>
            <Keyboard aria-hidden="true" size={18} />
          </button>
        </div>
      </header>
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
      <Grid ref={gridRef} session={session} inputRef={cellInput} editorRef={cellBox} onKeyDown={onKeyDown} onMenu={setMenu} />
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
          {...menu}
          onClose={(refocus) => {
            setMenu(null);
            if (refocus) focusGrid();
          }}
        />
      ) : null}
      {showShortcuts ? <ShortcutList onClose={() => { setShowShortcuts(false); focusGrid(); }} /> : null}
    </div>
  );
}
