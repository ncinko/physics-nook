/** The right-click menus of the grid. */
import { colName } from '../../lib/sheets/address';
import { isFullCols, isFullRows, lastRange } from '../../lib/sheets/selection';
import type { PasteMode, Session } from '../../lib/sheets/session';
import { comboLabel, shortcutLabel } from '../../lib/sheets/shortcuts';
import type { ShortcutId } from '../../lib/sheets/shortcuts';
import { copyFromMenu, pasteFromMenu } from './clipboardActions';
import type { MenuItem } from './ContextMenu';
import { fitLines } from './fitLines';
import { isMac } from './useSession';

export const gridMenu = (session: Session): MenuItem[] => {
  const { sheet } = session;
  const range = lastRange(session.selection);
  const mac = isMac();
  const wholeRows = isFullRows(sheet, range);
  const wholeCols = isFullCols(sheet, range);
  const item = (id: string, label: string, onSelect: () => void, shortcut?: ShortcutId | string): MenuItem => ({
    label,
    shortcut: shortcut && (shortcut.startsWith('Mod+') ? comboLabel(shortcut, mac) : shortcutLabel(shortcut as ShortcutId, mac)),
    onSelect: () => {
      session.emit({ type: 'menu', id });
      onSelect();
    },
  });
  const paste = (mode: PasteMode) => (): void => void pasteFromMenu(session, mode, comboLabel('Mod+KeyV', mac));

  const lineItems = (axis: 'row' | 'col', isWhole: boolean): MenuItem[] => {
    const [first, last] = session.selectedLines(axis);
    const count = last - first + 1;
    const noun = axis === 'row' ? 'row' : 'column';
    const some = count === 1 ? noun : `${count} ${noun}s`;
    const [before, after] = axis === 'row' ? ['above', 'below'] : ['left', 'right'];
    const items: MenuItem[] = [
      item(`insert-${noun}-before`, `Insert ${some} ${before}`, () => session.insertLines(axis, 'before'), isWhole ? 'insertLines' : undefined),
      item(`insert-${noun}-after`, `Insert ${some} ${after}`, () => session.insertLines(axis, 'after')),
      item(`delete-${noun}`, `Delete ${some}`, () => session.deleteLines(axis), isWhole ? 'deleteLines' : undefined),
    ];
    if (!isWhole) return items;
    const frozen = axis === 'row' ? sheet.frozenRows : sheet.frozenCols;
    const upTo = axis === 'row' ? String(last + 1) : colName(last);
    items.push(
      { separator: true },
      item(`hide-${noun}`, `Hide ${some}`, () => session.hideLines(axis), axis === 'row' ? 'hideRows' : 'hideCols'),
      ...(session.hasHidden(axis) ? [item(`show-${noun}`, `Show hidden ${noun}s`, () => session.showLines(axis), axis === 'row' ? 'showRows' : 'showCols')] : []),
      item(`fit-${noun}`, `Fit to data`, () => fitLines(session, axis, Array.from({ length: count }, (_, i) => first + i))),
      { separator: true },
      ...(frozen === last + 1 ? [] : [item(`freeze-${noun}`, `Freeze up to ${noun} ${upTo}`, () => session.freeze(axis, last + 1))]),
      ...(frozen ? [item(`unfreeze-${noun}`, `Unfreeze ${noun}s`, () => session.freeze(axis, 0))] : []),
    );
    return items;
  };

  return [
    item('cut', 'Cut', () => void copyFromMenu(session, true), 'Mod+KeyX'),
    item('copy', 'Copy', () => void copyFromMenu(session, false), 'Mod+KeyC'),
    item('paste', 'Paste', paste('all'), 'Mod+KeyV'),
    item('paste-values', 'Paste values only', paste('values'), 'pasteValues'),
    item('paste-format', 'Paste format only', paste('format')),
    item('paste-transposed', 'Paste transposed', paste('transpose')),
    { separator: true },
    ...(wholeCols && !wholeRows ? [] : lineItems('row', wholeRows)),
    ...(wholeCols === wholeRows ? [{ separator: true } as const] : []),
    ...(wholeRows && !wholeCols ? [] : lineItems('col', wholeCols)),
    { separator: true },
    { ...item('clear', 'Clear contents', () => session.clearSelection()), shortcut: 'Delete' } as MenuItem,
  ];
};
