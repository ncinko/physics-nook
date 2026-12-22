/**
 * Every keyboard shortcut, in one table. "Mod" is Ctrl, or ⌘ on a Mac. Keys a
 * browser keeps for itself (Ctrl+T, Ctrl+N, Ctrl+W) cannot be used by a page.
 */
export type ShortcutGroup = 'Move around' | 'Select' | 'Edit' | 'Format' | 'Borders' | 'Data' | 'Rows and columns' | 'Sheets' | 'File and help' | 'Menus';

export interface Shortcut {
  id: string;
  group: ShortcutGroup;
  label: string;
  /** The first is the one shown. */
  keys: string[];
  /** Only when a Mac uses something else. */
  mac?: string[];
  /** Works while a cell is being typed in too: the entry is finished first. */
  anywhere?: true;
}

export const SHORTCUTS = [
  { id: 'jumpUp', group: 'Move around', label: 'To the edge of the data, up', keys: ['Mod+ArrowUp'] },
  { id: 'jumpDown', group: 'Move around', label: 'To the edge of the data, down', keys: ['Mod+ArrowDown'] },
  { id: 'jumpLeft', group: 'Move around', label: 'To the edge of the data, left', keys: ['Mod+ArrowLeft'] },
  { id: 'jumpRight', group: 'Move around', label: 'To the edge of the data, right', keys: ['Mod+ArrowRight'] },
  { id: 'rowStart', group: 'Move around', label: 'To the start of the row', keys: ['Home'] },
  { id: 'rowEnd', group: 'Move around', label: 'To the end of the row', keys: ['End'] },
  { id: 'sheetStart', group: 'Move around', label: 'To the start of the sheet', keys: ['Mod+Home'] },
  { id: 'sheetEnd', group: 'Move around', label: 'To the end of the sheet', keys: ['Mod+End'] },
  { id: 'pageUp', group: 'Move around', label: 'One screen up', keys: ['PageUp'] },
  { id: 'pageDown', group: 'Move around', label: 'One screen down', keys: ['PageDown'] },
  { id: 'showActive', group: 'Move around', label: 'Scroll back to the active cell', keys: ['Mod+Backspace'] },
  { id: 'goTo', group: 'Move around', label: 'Go to a cell or range', keys: ['Mod+KeyG'] },

  { id: 'extendUp', group: 'Select', label: 'Extend the selection up', keys: ['Shift+ArrowUp'] },
  { id: 'extendDown', group: 'Select', label: 'Extend the selection down', keys: ['Shift+ArrowDown'] },
  { id: 'extendLeft', group: 'Select', label: 'Extend the selection left', keys: ['Shift+ArrowLeft'] },
  { id: 'extendRight', group: 'Select', label: 'Extend the selection right', keys: ['Shift+ArrowRight'] },
  { id: 'extendJumpUp', group: 'Select', label: 'Extend to the edge of the data, up', keys: ['Mod+Shift+ArrowUp'] },
  { id: 'extendJumpDown', group: 'Select', label: 'Extend to the edge of the data, down', keys: ['Mod+Shift+ArrowDown'] },
  { id: 'extendJumpLeft', group: 'Select', label: 'Extend to the edge of the data, left', keys: ['Mod+Shift+ArrowLeft'] },
  { id: 'extendJumpRight', group: 'Select', label: 'Extend to the edge of the data, right', keys: ['Mod+Shift+ArrowRight'] },
  { id: 'extendRowStart', group: 'Select', label: 'Extend to the start of the row', keys: ['Shift+Home'] },
  { id: 'extendRowEnd', group: 'Select', label: 'Extend to the end of the row', keys: ['Shift+End'] },
  { id: 'extendSheetStart', group: 'Select', label: 'Extend to the start of the sheet', keys: ['Mod+Shift+Home'] },
  { id: 'extendSheetEnd', group: 'Select', label: 'Extend to the end of the sheet', keys: ['Mod+Shift+End'] },
  { id: 'selectAll', group: 'Select', label: 'Select the data, then everything', keys: ['Mod+KeyA'] },
  { id: 'selectColumn', group: 'Select', label: 'Select the column', keys: ['Ctrl+Space'] },
  { id: 'selectRow', group: 'Select', label: 'Select the row', keys: ['Shift+Space'] },

  { id: 'undo', group: 'Edit', label: 'Undo', keys: ['Mod+KeyZ'] },
  { id: 'redo', group: 'Edit', label: 'Redo', keys: ['Mod+KeyY', 'Mod+Shift+KeyZ'] },
  { id: 'edit', group: 'Edit', label: 'Edit the cell', keys: ['F2'] },
  { id: 'fillRange', group: 'Edit', label: 'Fill the selection with this entry', keys: ['Mod+Enter'] },
  { id: 'fillDown', group: 'Edit', label: 'Fill down', keys: ['Mod+KeyD'] },
  { id: 'fillRight', group: 'Edit', label: 'Fill right', keys: ['Mod+KeyR'] },
  { id: 'pasteValues', group: 'Edit', label: 'Paste values only', keys: ['Mod+Shift+KeyV'] },
  { id: 'insertDate', group: 'Edit', label: "Insert today's date", keys: ['Mod+Semicolon'] },
  { id: 'insertTime', group: 'Edit', label: 'Insert the time now', keys: ['Mod+Shift+Semicolon'] },

  { id: 'find', group: 'Edit', label: 'Find', keys: ['Mod+KeyF'], anywhere: true },
  { id: 'findReplace', group: 'Edit', label: 'Find and replace', keys: ['Mod+KeyH'], mac: ['Mod+Shift+KeyH'], anywhere: true },
  { id: 'link', group: 'Edit', label: 'Insert or edit a link', keys: ['Mod+KeyK'], anywhere: true },
  { id: 'note', group: 'Edit', label: 'Insert or edit a note', keys: ['Shift+F2'] },
  { id: 'sum', group: 'Edit', label: 'Add up the numbers', keys: ['Alt+Equal'], mac: ['Mod+Shift+KeyT'] },
  { id: 'showFormulas', group: 'Edit', label: 'Show formulas', keys: ['Ctrl+Backquote'] },

  { id: 'bold', group: 'Format', label: 'Bold', keys: ['Mod+KeyB'] },
  { id: 'italic', group: 'Format', label: 'Italic', keys: ['Mod+KeyI'] },
  { id: 'underline', group: 'Format', label: 'Underline', keys: ['Mod+KeyU'] },
  { id: 'strike', group: 'Format', label: 'Strikethrough', keys: ['Alt+Shift+Digit5'], mac: ['Mod+Shift+KeyX'] },
  { id: 'alignLeft', group: 'Format', label: 'Align left', keys: ['Mod+Shift+KeyL'] },
  { id: 'alignCenter', group: 'Format', label: 'Align centre', keys: ['Mod+Shift+KeyE'] },
  { id: 'alignRight', group: 'Format', label: 'Align right', keys: ['Mod+Shift+KeyR'] },
  { id: 'formatNumber', group: 'Format', label: 'Show as a number with 2 decimals', keys: ['Ctrl+Shift+Digit1'] },
  { id: 'formatTime', group: 'Format', label: 'Show as a time', keys: ['Ctrl+Shift+Digit2'] },
  { id: 'formatDate', group: 'Format', label: 'Show as a date', keys: ['Ctrl+Shift+Digit3'] },
  { id: 'formatCurrency', group: 'Format', label: 'Show as currency', keys: ['Ctrl+Shift+Digit4'] },
  { id: 'formatPercent', group: 'Format', label: 'Show as a percentage', keys: ['Ctrl+Shift+Digit5'] },
  { id: 'formatScientific', group: 'Format', label: 'Show in scientific notation', keys: ['Ctrl+Shift+Digit6'] },
  { id: 'clearFormat', group: 'Format', label: 'Clear formatting', keys: ['Mod+Backslash'] },

  { id: 'borderTop', group: 'Borders', label: 'Top border', keys: ['Alt+Shift+Digit1'] },
  { id: 'borderRight', group: 'Borders', label: 'Right border', keys: ['Alt+Shift+Digit2'] },
  { id: 'borderBottom', group: 'Borders', label: 'Bottom border', keys: ['Alt+Shift+Digit3'] },
  { id: 'borderLeft', group: 'Borders', label: 'Left border', keys: ['Alt+Shift+Digit4'] },
  { id: 'borderNone', group: 'Borders', label: 'Remove borders', keys: ['Alt+Shift+Digit6'] },
  { id: 'borderOuter', group: 'Borders', label: 'Border around the selection', keys: ['Alt+Shift+Digit7'] },

  { id: 'openChoices', group: 'Data', label: 'Open the filter or list of this cell', keys: ['Mod+Alt+KeyR'] },

  { id: 'insertLines', group: 'Rows and columns', label: 'Insert rows or columns', keys: ['Mod+Alt+Equal', 'Mod+Alt+Shift+Equal'] },
  { id: 'deleteLines', group: 'Rows and columns', label: 'Delete rows or columns', keys: ['Mod+Alt+Minus'] },
  { id: 'hideRows', group: 'Rows and columns', label: 'Hide rows', keys: ['Mod+Alt+Digit9'] },
  { id: 'showRows', group: 'Rows and columns', label: 'Show hidden rows', keys: ['Mod+Shift+Digit9'] },
  { id: 'hideCols', group: 'Rows and columns', label: 'Hide columns', keys: ['Mod+Alt+Digit0'] },
  { id: 'showCols', group: 'Rows and columns', label: 'Show hidden columns', keys: ['Mod+Shift+Digit0'] },

  { id: 'addSheet', group: 'Sheets', label: 'Add a sheet', keys: ['Shift+F11'] },
  { id: 'nextSheet', group: 'Sheets', label: 'Next sheet', keys: ['Alt+ArrowDown', 'Mod+Shift+PageDown'], mac: ['Mod+Shift+PageDown'] },
  { id: 'previousSheet', group: 'Sheets', label: 'Previous sheet', keys: ['Alt+ArrowUp', 'Mod+Shift+PageUp'], mac: ['Mod+Shift+PageUp'] },

  { id: 'open', group: 'File and help', label: 'My sheets', keys: ['Mod+KeyO'], anywhere: true },
  { id: 'save', group: 'File and help', label: 'Save now (every change is saved anyway)', keys: ['Mod+KeyS'], anywhere: true },
  { id: 'print', group: 'File and help', label: 'Print, or save as PDF', keys: ['Mod+KeyP'], anywhere: true },
  { id: 'shortcuts', group: 'File and help', label: 'This list of shortcuts', keys: ['Mod+Slash'], anywhere: true },

  { id: 'menuFile', group: 'Menus', label: 'File menu', keys: ['Alt+KeyF', 'Alt+Shift+KeyF'], mac: ['Ctrl+Alt+KeyF'] },
  { id: 'menuEdit', group: 'Menus', label: 'Edit menu', keys: ['Alt+KeyE', 'Alt+Shift+KeyE'], mac: ['Ctrl+Alt+KeyE'] },
  { id: 'menuView', group: 'Menus', label: 'View menu', keys: ['Alt+KeyV', 'Alt+Shift+KeyV'], mac: ['Ctrl+Alt+KeyV'] },
  { id: 'menuInsert', group: 'Menus', label: 'Insert menu', keys: ['Alt+KeyI', 'Alt+Shift+KeyI'], mac: ['Ctrl+Alt+KeyI'] },
  { id: 'menuFormat', group: 'Menus', label: 'Format menu', keys: ['Alt+KeyO', 'Alt+Shift+KeyO'], mac: ['Ctrl+Alt+KeyO'] },
  { id: 'menuData', group: 'Menus', label: 'Data menu', keys: ['Alt+KeyD', 'Alt+Shift+KeyD'], mac: ['Ctrl+Alt+KeyD'] },
  { id: 'menuHelp', group: 'Menus', label: 'Help menu', keys: ['Alt+KeyH', 'Alt+Shift+KeyH'], mac: ['Ctrl+Alt+KeyH'] },
] as const satisfies readonly Shortcut[];

export type ShortcutId = (typeof SHORTCUTS)[number]['id'];

export interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const keysOf = (shortcut: Shortcut, mac: boolean): string[] => (mac && shortcut.mac) || shortcut.keys;

const matches = (combo: string, press: KeyPress, mac: boolean): boolean => {
  const parts = combo.split('+');
  const key = parts.pop()!;
  const has = (part: string): boolean => parts.includes(part);
  const ctrl = has('Ctrl') || (!mac && has('Mod'));
  if (ctrl !== press.ctrlKey || (mac && has('Mod')) !== press.metaKey) return false;
  if (has('Alt') !== press.altKey || has('Shift') !== press.shiftKey) return false;
  // Letters go by what the key types, so other keyboard layouts work; symbols and digits by position.
  if (/^Key[A-Z]$/.test(key)) return /^[a-z]$/i.test(press.key) ? press.key.toUpperCase() === key[3] : press.code === key;
  return press.key === key || press.code === key;
};

export const matchShortcut = (press: KeyPress, mac: boolean): ShortcutId | null =>
  SHORTCUTS.find((shortcut) => keysOf(shortcut, mac).some((combo) => matches(combo, press, mac)))?.id ?? null;

const NAMES: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Semicolon: ';', Equal: '=', Minus: '-', PageUp: 'Page Up', PageDown: 'Page Down', Slash: '/', Backslash: '\\', Backquote: '`',
};

/** "Ctrl+Shift+V", or "⌘⇧V" on a Mac. */
export const comboLabel = (combo: string, mac: boolean): string => {
  const parts = combo.split('+').map((part) => NAMES[part] ?? part.replace(/^(Key|Digit)/, ''));
  if (!mac) return parts.map((part) => (part === 'Mod' ? 'Ctrl' : part)).join('+');
  const symbols: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };
  return parts.map((part) => symbols[part] ?? part).join('');
};

/** Whether a shortcut also works while typing in a cell. */
export const worksAnywhere = (id: ShortcutId): boolean => {
  const shortcut: Shortcut = SHORTCUTS.find((candidate) => candidate.id === id)!;
  return shortcut.anywhere === true;
};

export const shortcutLabel = (id: ShortcutId, mac: boolean): string =>
  comboLabel(keysOf(SHORTCUTS.find((shortcut) => shortcut.id === id)!, mac)[0], mac);
