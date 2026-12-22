/** What each key does, in the grid and while editing. */
import type { KeyboardEvent } from 'react';
import { toggleCheckboxes } from '../../lib/sheets/dataActions';
import { lastRange } from '../../lib/sheets/selection';
import type { Direction } from '../../lib/sheets/selection';
import type { Session } from '../../lib/sheets/session';
import { matchShortcut } from '../../lib/sheets/shortcuts';
import type { ShortcutId } from '../../lib/sheets/shortcuts';
import { hasChoices, isAction, perform } from './actions';
import type { App } from './actions';
import { isMac } from './useSession';

export interface KeyHelpers {
  app: App;
  pageRows(): number;
  reveal(): void;
  scrollHome(): void;
  focusNameBox(): void;
  /** The next paste, which the browser starts by itself, is of values only. */
  pasteValuesNext(): void;
}

const ARROWS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

const runShortcut = (session: Session, id: ShortcutId, helpers: KeyHelpers): void => {
  const last = lastRange(session.selection);
  const jump = /^(extend)?(?:J|j)ump(Up|Down|Left|Right)$/.exec(id);
  const extend = /^extend(Up|Down|Left|Right)$/.exec(id);
  const place = /^(extendR|extendS|r|s)(owStart|owEnd|heetStart|heetEnd)$/.exec(id);
  if (jump) session.move(jump[2].toLowerCase() as Direction, { jump: true, extend: jump[1] !== undefined });
  else if (extend) session.move(extend[1].toLowerCase() as Direction, { extend: true });
  else if (place) {
    session.moveTo(`${place[1].slice(-1).toLowerCase()}${place[2]}` as 'rowStart', place[1].startsWith('extend'));
  } else {
    switch (id) {
      case 'pageUp': session.moveRows(-helpers.pageRows()); break;
      case 'pageDown': session.moveRows(helpers.pageRows()); break;
      case 'goTo': helpers.focusNameBox(); return;
      case 'selectColumn': session.selectLines('col', last.c1, last.c2); return;
      case 'selectRow': session.selectLines('row', last.r1, last.r2); return;
      case 'edit': session.beginEdit(null); break;
      case 'fillRange': session.commitToSelection(); break;
      case 'fillDown': session.fillToward('down'); break;
      case 'fillRight': session.fillToward('right'); break;
      case 'insertDate': session.insertNow('date'); break;
      case 'insertTime': session.insertNow('time'); break;
      case 'nextSheet': session.stepSheet(1); break;
      case 'previousSheet': session.stepSheet(-1); break;
      default:
    }
  }
  if (id === 'sheetStart') helpers.scrollHome();
  helpers.reveal();
};

const gridKey = (session: Session, event: KeyboardEvent, helpers: KeyHelpers): boolean => {
  const id = matchShortcut(event.nativeEvent, isMac());
  if (id) {
    if (isAction(id) && id !== 'pasteValues') {
      perform(helpers.app, id, 'shortcut');
      if (!/^menu|^find|^selectAll$/.test(id)) helpers.reveal();
      return true;
    }
    session.emit({ type: 'shortcut', id });
    if (id === 'pasteValues') {
      helpers.pasteValuesNext();
      return false;
    }
    runShortcut(session, id, helpers);
    return true;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  const direction = ARROWS[event.key];
  if (direction) session.move(direction, { extend: event.shiftKey });
  else if (event.key === 'Tab') session.advance(event.shiftKey ? 'left' : 'right');
  else if (event.key === ' ' && toggleCheckboxes(session)) return true;
  else if (event.key === 'Enter') {
    if (event.shiftKey) session.advance('up');
    else if (session.hasMany || session.inTabRun) session.advance('down');
    else if (hasChoices(session) === 'list') helpers.app.openChoices();
    else session.beginEdit(null);
  } else if (event.key === 'Delete' || event.key === 'Backspace') session.clearSelection();
  else if (event.key === 'Escape') {
    session.clearClip();
    session.setRoller(null);
    session.say(null);
  } else return false;
  helpers.reveal();
  return true;
};

const editKey = (session: Session, event: KeyboardEvent<HTMLTextAreaElement>, helpers: KeyHelpers): boolean => {
  const edit = session.edit!;
  const mod = event.ctrlKey || event.metaKey;
  const direction = ARROWS[event.key];
  if (edit.suggestions) {
    if (direction === 'up' || direction === 'down') {
      session.moveSuggestion(direction === 'down' ? 1 : -1);
      return true;
    }
    if (event.key === 'Escape') {
      session.closeSuggestions();
      return true;
    }
    const { items, start, end } = edit.suggestions;
    const isTyped = items[edit.suggestionIndex].kind === 'name' && items[edit.suggestionIndex].name.toLowerCase() === edit.text.slice(start, end).toLowerCase();
    if (event.key === 'Tab' || (event.key === 'Enter' && !mod && !event.altKey && !event.shiftKey && !isTyped)) {
      session.acceptSuggestion();
      return true;
    }
  }
  if (event.key === 'Escape') session.cancelEdit();
  else if (event.key === 'Tab') session.commitEdit(event.shiftKey ? 'left' : 'right');
  else if (event.key === 'Enter') {
    if (mod && session.hasMany) session.commitToSelection();
    else if (mod || event.altKey) {
      const { selectionStart, selectionEnd } = event.currentTarget;
      const text = `${edit.text.slice(0, selectionStart)}\n${edit.text.slice(selectionEnd)}`;
      session.type(text, selectionStart + 1, selectionStart + 1, edit.source);
      return true;
    } else session.commitEdit(event.shiftKey ? 'up' : 'down');
  } else if (event.key === 'F4') {
    session.cycleAbsolute();
    return true;
  } else if (event.key === 'F2') {
    session.setMode(edit.mode === 'edit' ? 'enter' : 'edit');
    return true;
  } else if (direction && edit.mode === 'enter' && edit.source === 'cell' && !event.altKey) {
    if (session.isPointing) {
      session.pointMove(direction, { extend: event.shiftKey, jump: mod });
      return true;
    }
    if (edit.text.startsWith('=') || event.shiftKey || mod) return false;
    session.commitEdit(direction);
  } else return false;
  helpers.reveal();
  return true;
};

/** Handles a key press from either editor, stopping the browser's own action when it was used. */
export const handleKey = (session: Session, event: KeyboardEvent<HTMLTextAreaElement>, helpers: KeyHelpers): void => {
  // Enter also finishes a word in Chinese, Japanese and Korean typing.
  if (event.nativeEvent.isComposing) return;
  if (session.edit ? editKey(session, event, helpers) : gridKey(session, event, helpers)) event.preventDefault();
};
