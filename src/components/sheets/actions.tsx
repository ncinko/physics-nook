/**
 * Everything the menus, the toolbar and the shortcuts can do, in one table. An
 * action with the same id as a shortcut in `shortcuts.ts` shows that shortcut.
 */
import type { ReactNode } from 'react';
import { addChart, findChart, pasteChart, removeChart } from '../../lib/sheets/chartActions';
import { insertCheckboxes, quickFunction, quickSort, sortBy, toggleFilter, trimSelection } from '../../lib/sheets/dataActions';
import { activeStyle, applyBorders, applyStyle, clearFormat, isMerged, mergeSelection, pickUpFormat, stepDecimals, stepSize, toggleStyle, unmerge } from '../../lib/sheets/formatting';
import { cellKey, contains } from '../../lib/sheets/address';
import { isFullCols, isFullRows, lastRange } from '../../lib/sheets/selection';
import type { PasteMode, Session } from '../../lib/sheets/session';
import { SHORTCUTS, comboLabel, shortcutLabel } from '../../lib/sheets/shortcuts';
import type { ShortcutId } from '../../lib/sheets/shortcuts';
import { NUMBER_FORMATS } from '../../lib/sheets/styles';
import type { BorderTarget } from '../../lib/sheets/styles';
import type { Chart } from '../../lib/sheets/chartTypes';
import type { CellStyle } from '../../lib/sheets/workbook';
import { downloadChart } from './chartPicture';
import { copyFromMenu, pasteFromMenu } from './clipboardActions';
import type { MenuItem, MenuRequest } from './ContextMenu';
import type { Files } from './files';
import { downloadCsv } from './transfer';
import { isMac } from './useSession';

export type DialogName = 'shortcuts' | 'functions' | 'files' | 'import' | 'print' | 'sort' | 'duplicates' | 'numberFormat' | 'split' | 'saving';
export type PanelName = 'conditional' | 'rules' | 'banding' | 'names' | 'chart';

/** What an action can ask of the window around the grid. */
export interface App {
  session: Session;
  /** null for a small sheet inside a page. */
  files: Files | null;
  openMenu(request: MenuRequest): void;
  /** A small form beside the active cell. */
  openForm(label: string, content: (close: () => void) => ReactNode): void;
  openLinkForm(): void;
  openNoteForm(): void;
  openDialog(name: DialogName): void;
  openPanel(name: PanelName): void;
  openFind(replace: boolean): void;
  /** The list or the filter of the active cell. */
  openChoices(): void;
  /** Room for cells, to fit a new chart in. */
  gridRoom(): { width: number; height: number };
  /** Scrolls the selected chart into view. */
  showChart(): void;
  openMenuBar(index: number): void;
  editTitle(): void;
  /** Ready for typing, also on a touch screen. */
  focusCell(): void;
}

export interface Action {
  label: string | ((session: Session) => string);
  run: (app: App) => void;
  shortcut?: string;
  disabled?: (session: Session) => boolean;
  checked?: (session: Session) => boolean;
  /** The action puts the focus somewhere itself. */
  keepFocus?: boolean;
}

const styleAction = (label: string, key: keyof CellStyle, value: string | null): Action => ({
  label,
  run: ({ session }) => applyStyle(session, { [key]: value }),
  checked: (session) => (activeStyle(session)[key] ?? null) === value,
});

const toggle = (label: string, key: 'bold' | 'italic' | 'underline' | 'strike'): Action => ({
  label, run: ({ session }) => toggleStyle(session, key), checked: (session) => activeStyle(session)[key] === true,
});

const numberAction = (id: string): Action => {
  const { label, pattern } = NUMBER_FORMATS.find((format) => format.id === id)!;
  return {
    label,
    run: ({ session }) => applyStyle(session, { numberFormat: pattern }, 'number format'),
    checked: (session) => activeStyle(session).numberFormat === (pattern ?? undefined),
  };
};

let border = { style: 'thin', color: '#000000' } as { style: 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double'; color: string };
/** The line that the border buttons and shortcuts draw. */
export const borderLine = (): typeof border => border;
export const setBorderLine = (changes: Partial<typeof border>): void => {
  border = { ...border, ...changes };
};
const borderAction = (label: string, target: BorderTarget): Action => ({ label, run: ({ session }) => applyBorders(session, target, border) });

const pasteAction = (label: string, mode: PasteMode): Action => ({
  label, run: ({ session }) => void pasteFromMenu(session, mode, comboLabel('Mod+KeyV', isMac())), ...(mode === 'all' ? { shortcut: 'Mod+KeyV' } : {}),
});

const countOf = (session: Session, axis: 'row' | 'col'): string => {
  const [first, last] = session.selectedLines(axis);
  const noun = axis === 'row' ? 'row' : 'column';
  return last === first ? noun : `${last - first + 1} ${noun}s`;
};

const sortSheet = (ascending: boolean) => ({ session }: App): void => {
  const { sheet, selection } = session;
  const { rows, cols } = session.engine.usedSize(sheet.id);
  if (rows > sheet.frozenRows) sortBy(session, { r1: sheet.frozenRows, c1: 0, r2: rows - 1, c2: Math.max(cols, 1) - 1 }, [{ col: selection.active.col, ascending }], false);
};

const wholeCols = (session: Session): boolean => isFullCols(session.sheet, lastRange(session.selection)) && !isFullRows(session.sheet, lastRange(session.selection));

const withChart = (session: Session, run: (chart: Chart) => void): void => {
  const chart = findChart(session, session.chartId);
  if (chart) run(chart);
};

export const ACTIONS = {
  newFile: { label: 'New', run: ({ files }) => void files?.create() },
  open: { label: 'My sheets…', run: (app) => app.openDialog('files'), keepFocus: true },
  importFile: { label: 'Import…', run: (app) => app.openDialog('import'), keepFocus: true },
  makeCopy: { label: 'Make a copy', run: ({ files }) => void files?.copy() },
  downloadCsv: { label: 'This sheet as CSV', run: ({ session }) => downloadCsv(session) },
  downloadPdf: { label: 'PDF…', run: (app) => app.openDialog('print'), keepFocus: true },
  print: { label: 'Print…', run: (app) => app.openDialog('print'), keepFocus: true },
  renameFile: { label: 'Rename', run: (app) => app.editTitle(), keepFocus: true },
  save: {
    label: 'Save now',
    run: ({ files, session }) => void files?.save().then(() => session.say(files.status === 'failed' ? 'This spreadsheet could not be saved in this browser.' : 'Saved on this device. Every change is saved as you make it.')),
  },

  undo: { label: 'Undo', run: ({ session }) => session.undo(), disabled: (session) => !session.canUndo },
  redo: { label: 'Redo', run: ({ session }) => session.redo(), disabled: (session) => !session.canRedo },
  cut: { label: 'Cut', run: ({ session }) => void copyFromMenu(session, true), shortcut: 'Mod+KeyX' },
  copy: { label: 'Copy', run: ({ session }) => void copyFromMenu(session, false), shortcut: 'Mod+KeyC' },
  paste: pasteAction('Paste', 'all'),
  pasteValues: pasteAction('Values only', 'values'),
  pasteFormat: pasteAction('Format only', 'format'),
  pasteTransposed: pasteAction('Transposed', 'transpose'),
  find: { label: 'Find', run: (app) => app.openFind(false), keepFocus: true },
  findReplace: { label: 'Find and replace', run: (app) => app.openFind(true), keepFocus: true },
  clearContents: { label: 'Values', run: ({ session }) => session.clearSelection() },
  selectAll: { label: 'Select all', run: ({ session }) => session.selectAll() },

  gridlines: {
    label: 'Gridlines', checked: (session) => session.sheet.gridlines,
    run: ({ session }) => void session.run('gridlines', { type: 'setFeatures', sheetId: session.activeSheetId, features: { gridlines: !session.sheet.gridlines } }, session.selection),
  },
  showFormulas: { label: 'Formulas', checked: (session) => session.view.formulas, run: ({ session }) => session.setView({ formulas: !session.view.formulas }) },
  formulaBar: { label: 'Formula bar', checked: (session) => session.view.formulaBar, run: ({ session }) => session.setView({ formulaBar: !session.view.formulaBar }) },

  rowsAbove: { label: (s) => `Insert ${countOf(s, 'row')} above`, run: ({ session }) => session.insertLines('row', 'before') },
  rowsBelow: { label: (s) => `Insert ${countOf(s, 'row')} below`, run: ({ session }) => session.insertLines('row', 'after') },
  colsLeft: { label: (s) => `Insert ${countOf(s, 'col')} left`, run: ({ session }) => session.insertLines('col', 'before') },
  colsRight: { label: (s) => `Insert ${countOf(s, 'col')} right`, run: ({ session }) => session.insertLines('col', 'after') },
  deleteRows: { label: (s) => `Delete ${countOf(s, 'row')}`, run: ({ session }) => session.deleteLines('row') },
  deleteCols: { label: (s) => `Delete ${countOf(s, 'col')}`, run: ({ session }) => session.deleteLines('col') },
  hideRows: { label: (s) => `Hide ${countOf(s, 'row')}`, run: ({ session }) => session.hideLines('row') },
  hideCols: { label: (s) => `Hide ${countOf(s, 'col')}`, run: ({ session }) => session.hideLines('col') },
  showRows: { label: 'Show hidden rows', run: ({ session }) => session.showLines('row') },
  showCols: { label: 'Show hidden columns', run: ({ session }) => session.showLines('col') },
  insertLines: { label: 'Insert rows or columns', run: ({ session }) => session.insertLines(wholeCols(session) ? 'col' : 'row', 'before') },
  deleteLines: { label: 'Delete rows or columns', run: ({ session }) => session.deleteLines(wholeCols(session) ? 'col' : 'row') },
  addSheet: { label: 'Sheet', run: ({ session }) => session.addSheet() },
  chart: {
    label: 'Chart', keepFocus: true,
    run: (app) => {
      addChart(app.session, app.gridRoom());
      app.openPanel('chart');
      app.showChart();
    },
  },
  editChart: { label: 'Edit chart', run: (app) => app.openPanel('chart'), keepFocus: true },
  downloadChart: { label: 'Download as PNG', run: ({ session }) => withChart(session, (chart) => void downloadChart(session, chart)) },
  duplicateChart: { label: 'Duplicate', run: ({ session }) => withChart(session, (chart) => pasteChart(session, chart, session.activeSheetId)) },
  deleteChart: { label: 'Delete chart', run: ({ session }) => withChart(session, ({ id }) => removeChart(session, id)) },
  link: { label: 'Link', run: (app) => app.openLinkForm(), keepFocus: true },
  note: { label: 'Note', run: (app) => app.openNoteForm(), keepFocus: true },
  checkbox: { label: 'Checkbox', run: ({ session }) => insertCheckboxes(session) },
  dropdown: { label: 'Drop-down list…', run: (app) => app.openPanel('rules'), keepFocus: true },
  sum: { label: 'SUM', run: ({ session }) => quickFunction(session, 'SUM') },
  allFunctions: { label: 'All functions…', run: (app) => app.openDialog('functions'), keepFocus: true },

  bold: toggle('Bold', 'bold'),
  italic: toggle('Italic', 'italic'),
  underline: toggle('Underline', 'underline'),
  strike: toggle('Strikethrough', 'strike'),
  sizeUp: { label: 'Increase font size', run: ({ session }) => stepSize(session, 1) },
  sizeDown: { label: 'Decrease font size', run: ({ session }) => stepSize(session, -1) },
  alignLeft: styleAction('Left', 'align', 'left'),
  alignCenter: styleAction('Centre', 'align', 'center'),
  alignRight: styleAction('Right', 'align', 'right'),
  alignTop: styleAction('Top', 'valign', 'top'),
  alignMiddle: styleAction('Middle', 'valign', 'middle'),
  alignBottom: { ...styleAction('Bottom', 'valign', null), checked: (session) => (activeStyle(session).valign ?? 'bottom') === 'bottom' },
  wrapOverflow: styleAction('Overflow', 'wrap', null),
  wrapWrap: styleAction('Wrap', 'wrap', 'wrap'),
  wrapClip: styleAction('Clip', 'wrap', 'clip'),
  formatAutomatic: numberAction('automatic'),
  formatText: numberAction('text'),
  formatNumber: numberAction('number'),
  formatPercent: numberAction('percent'),
  formatScientific: numberAction('scientific'),
  formatAccounting: numberAction('accounting'),
  formatCurrency: numberAction('currency'),
  formatRounded: numberAction('currency-rounded'),
  formatDate: numberAction('date'),
  formatTime: numberAction('time'),
  formatDateTime: numberAction('datetime'),
  formatDuration: numberAction('duration'),
  customFormat: { label: 'Custom number format…', run: (app) => app.openDialog('numberFormat'), keepFocus: true },
  moreDecimals: { label: 'Increase decimal places', run: ({ session }) => stepDecimals(session, 1) },
  fewerDecimals: { label: 'Decrease decimal places', run: ({ session }) => stepDecimals(session, -1) },
  mergeAll: { label: 'Merge all', run: ({ session }) => mergeSelection(session, 'all') },
  mergeHorizontal: { label: 'Merge horizontally', run: ({ session }) => mergeSelection(session, 'horizontal') },
  mergeVertical: { label: 'Merge vertically', run: ({ session }) => mergeSelection(session, 'vertical') },
  unmerge: { label: 'Unmerge', run: ({ session }) => unmerge(session), disabled: (session) => !isMerged(session) },
  borderTop: borderAction('Top border', 'top'),
  borderRight: borderAction('Right border', 'right'),
  borderBottom: borderAction('Bottom border', 'bottom'),
  borderLeft: borderAction('Left border', 'left'),
  borderNone: borderAction('Remove borders', 'none'),
  borderOuter: borderAction('Outer border', 'outer'),
  borderAll: borderAction('All borders', 'all'),
  borderInner: borderAction('Inner borders', 'inner'),
  borderHorizontal: borderAction('Horizontal borders', 'horizontal'),
  borderVertical: borderAction('Vertical borders', 'vertical'),
  clearFormat: { label: 'Clear formatting', run: ({ session }) => clearFormat(session) },
  paintFormat: { label: 'Paint format', run: ({ session }) => pickUpFormat(session), checked: (session) => session.roller !== null },
  conditional: { label: 'Conditional formatting…', run: (app) => app.openPanel('conditional'), keepFocus: true },
  banding: { label: 'Alternating colours…', run: (app) => app.openPanel('banding'), keepFocus: true },

  sortSheetUp: { label: 'Sort sheet A to Z', run: sortSheet(true) },
  sortSheetDown: { label: 'Sort sheet Z to A', run: sortSheet(false) },
  sortUp: { label: 'Sort range A to Z', run: ({ session }) => quickSort(session, true) },
  sortDown: { label: 'Sort range Z to A', run: ({ session }) => quickSort(session, false) },
  sortMore: { label: 'More sorting options…', run: (app) => app.openDialog('sort'), keepFocus: true },
  filter: { label: (s) => (s.sheet.filter ? 'Remove the filter' : 'Create a filter'), run: ({ session }) => toggleFilter(session), checked: undefined },
  openChoices: { label: 'Open the filter or list of this cell', run: (app) => app.openChoices(), keepFocus: true },
  names: { label: 'Named ranges…', run: (app) => app.openPanel('names'), keepFocus: true },
  rules: { label: 'Data validation…', run: (app) => app.openPanel('rules'), keepFocus: true },
  duplicates: { label: 'Remove duplicates…', run: (app) => app.openDialog('duplicates'), keepFocus: true },
  trim: { label: 'Trim whitespace', run: ({ session }) => trimSelection(session) },
  splitCustom: { label: 'Other separator…', run: (app) => app.openDialog('split'), keepFocus: true },

  shortcuts: { label: 'Keyboard shortcuts', run: (app) => app.openDialog('shortcuts'), keepFocus: true },
  saving: { label: 'Where work is saved', run: (app) => app.openDialog('saving'), keepFocus: true },
  menuFile: { label: 'File', run: (app) => app.openMenuBar(0), keepFocus: true },
  menuEdit: { label: 'Edit', run: (app) => app.openMenuBar(1), keepFocus: true },
  menuView: { label: 'View', run: (app) => app.openMenuBar(2), keepFocus: true },
  menuInsert: { label: 'Insert', run: (app) => app.openMenuBar(3), keepFocus: true },
  menuFormat: { label: 'Format', run: (app) => app.openMenuBar(4), keepFocus: true },
  menuData: { label: 'Data', run: (app) => app.openMenuBar(5), keepFocus: true },
  menuHelp: { label: 'Help', run: (app) => app.openMenuBar(6), keepFocus: true },
} satisfies Record<string, Action>;

export type ActionId = keyof typeof ACTIONS;

const actionOf = (id: ActionId): Action => ACTIONS[id];
export const isAction = (id: string): id is ActionId => id in ACTIONS;

export const labelOf = (id: ActionId, session: Session): string => {
  const { label } = actionOf(id);
  return typeof label === 'string' ? label : label(session);
};

export const shortcutOf = (id: ActionId): string | undefined => {
  const { shortcut } = actionOf(id);
  if (shortcut) return comboLabel(shortcut, isMac());
  return SHORTCUTS.some((entry) => entry.id === id) ? shortcutLabel(id as ShortcutId, isMac()) : undefined;
};

export const isChecked = (id: ActionId, session: Session): boolean => actionOf(id).checked?.(session) ?? false;
export const isDisabled = (id: ActionId, session: Session): boolean => actionOf(id).disabled?.(session) ?? false;

/** Finishes what is being typed, then runs the action. `from` says what lessons are told. */
export const perform = (app: App, id: ActionId, from: 'menu' | 'shortcut' = 'menu'): void => {
  const { session } = app;
  if (id !== 'undo' && id !== 'redo' && !session.commitEdit()) return;
  if (isDisabled(id, session)) return;
  session.emit({ type: from, id });
  actionOf(id).run(app);
};

/** An action as a menu item. */
export const item = (app: App, id: ActionId, changes: { label?: string; hint?: string } = {}): MenuItem => {
  const action = actionOf(id);
  return {
    id,
    label: changes.label ?? labelOf(id, app.session),
    hint: changes.hint,
    shortcut: shortcutOf(id),
    disabled: isDisabled(id, app.session),
    checked: action.checked ? isChecked(id, app.session) : undefined,
    keepFocus: action.keepFocus,
    onSelect: () => perform(app, id),
  };
};

/** The rule of the active cell, when it opens a list. */
export const hasChoices = (session: Session): 'filter' | 'list' | null => {
  const { sheet, selection } = session;
  const { row, col } = selection.active;
  if (sheet.filter && row === sheet.filter.range.r1 && contains(sheet.filter.range, row, col)) return 'filter';
  const rule = sheet.cells.get(cellKey(row, col))?.rule;
  return rule?.type === 'list' || rule?.type === 'range' ? 'list' : null;
};
