/** What is in each menu. */
import { colName } from '../../lib/sheets/address';
import { quickFunction, splitSelection } from '../../lib/sheets/dataActions';
import { activeStyle, applyStyle } from '../../lib/sheets/formatting';
import { functions } from '../../lib/sheets/functions';
import { displayText } from '../../lib/sheets/display';
import { isFullCols, isFullRows, lastRange } from '../../lib/sheets/selection';
import { FONTS, FONT_SIZES, NUMBER_FORMATS } from '../../lib/sheets/styles';
import { item } from './actions';
import type { ActionId, App } from './actions';
import type { MenuItem } from './ContextMenu';
import { LESSONS } from '../../lib/sheets/lessons';
import { loadProgress } from './lessonProgress';
import { fitLines } from './fitLines';

const LINE = { separator: true } as const;

/** An item that is not in the table of actions, because it carries a value. */
const own = (app: App, id: string, label: string, run: () => void, more: { checked?: boolean; disabled?: boolean; title?: string; hint?: string } = {}): MenuItem => ({
  id, label, ...more,
  onSelect: () => {
    if (!app.session.commitEdit()) return;
    app.session.emit({ type: 'menu', id });
    run();
  },
});

const list = (app: App, ...ids: (ActionId | null)[]): MenuItem[] => ids.map((id) => (id ? item(app, id) : LINE));

export const zoomItems = (app: App): MenuItem[] =>
  [0.5, 0.75, 0.9, 1, 1.25, 1.5, 2].map((zoom) => own(app, 'zoom', `${zoom * 100}%`, () => app.session.setView({ zoom }), { checked: app.session.view.zoom === zoom }));

const FORMAT_ACTIONS: Record<string, ActionId> = {
  automatic: 'formatAutomatic', text: 'formatText', number: 'formatNumber', percent: 'formatPercent', scientific: 'formatScientific', accounting: 'formatAccounting',
  currency: 'formatCurrency', 'currency-rounded': 'formatRounded', date: 'formatDate', time: 'formatTime', datetime: 'formatDateTime', duration: 'formatDuration',
};
export const numberItems = (app: App): MenuItem[] => [
  { heading: 'Changes how a number looks, not its value' },
  ...NUMBER_FORMATS.flatMap(({ id, pattern, example }): MenuItem[] => {
    const entry = item(app, FORMAT_ACTIONS[id], { hint: id === 'text' ? undefined : displayText(example, pattern ?? undefined) });
    // The example says more here than the keys do.
    const shown = { ...entry, shortcut: undefined } as MenuItem;
    return ['number', 'accounting', 'date'].includes(id) ? [LINE, shown] : [shown];
  }),
  LINE, item(app, 'moreDecimals'), item(app, 'fewerDecimals'), LINE, item(app, 'customFormat'),
];

export const fontItems = (app: App): MenuItem[] => {
  const now = activeStyle(app.session).font ?? 'Arial';
  return FONTS.map((font) => own(app, 'font', font, () => applyStyle(app.session, { font: font === 'Arial' ? null : font }), { checked: font === now }));
};

export const sizeItems = (app: App): MenuItem[] => {
  const now = activeStyle(app.session).size ?? 10;
  return FONT_SIZES.map((size) => own(app, 'size', String(size), () => applyStyle(app.session, { size: size === 10 ? null : size }), { checked: size === now }));
};

export const rotateItems = (app: App): MenuItem[] => {
  const now = activeStyle(app.session).rotate ?? 0;
  return [['None', 0], ['Tilt up', 45], ['Tilt down', -45], ['Rotate up', 90], ['Rotate down', -90]].map(([label, angle]) =>
    own(app, 'rotate', label as string, () => applyStyle(app.session, { rotate: (angle as number) || null }), { checked: angle === now }));
};

export const alignItems = (app: App): MenuItem[] => list(app, 'alignLeft', 'alignCenter', 'alignRight');
export const valignItems = (app: App): MenuItem[] => list(app, 'alignTop', 'alignMiddle', 'alignBottom');
export const wrapItems = (app: App): MenuItem[] => list(app, 'wrapOverflow', 'wrapWrap', 'wrapClip');
export const mergeItems = (app: App): MenuItem[] => list(app, 'mergeAll', 'mergeHorizontal', 'mergeVertical', null, 'unmerge');

export const functionItems = (app: App): MenuItem[] => {
  const { session } = app;
  const start = (name: string): void => {
    quickFunction(session, name);
    app.focusCell();
  };
  const one = (name: string): MenuItem => own(app, 'function', name, () => start(name), { title: functions.get(name)?.description });
  const categories = [...new Set([...functions.values()].map((definition) => definition.category))];
  return [
    ...['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN', 'STDEV'].map(one),
    LINE,
    ...categories.map((category): MenuItem => ({
      label: category,
      items: () => [...functions.values()].filter((definition) => definition.category === category).map(({ name }) => name).sort().map((name) =>
        own(app, 'function', name, () => {
          session.beginEdit(`=${name}(`);
          app.focusCell();
        }, { title: functions.get(name)?.description })),
    })),
    LINE,
    item(app, 'allFunctions'),
  ];
};

const freezeItems = (app: App): MenuItem[] => {
  const { session } = app;
  const { sheet, selection } = session;
  const { r2: row, c2: col } = session.cellRange(selection.active);
  const some = (axis: 'row' | 'col', count: number): MenuItem => {
    const noun = axis === 'row' ? 'row' : 'column';
    return own(app, 'freeze', count ? `${count} ${noun}${count > 1 ? 's' : ''}` : `No ${noun}s`, () => session.freeze(axis, count), { checked: (axis === 'row' ? sheet.frozenRows : sheet.frozenCols) === count });
  };
  return [
    some('row', 0), some('row', 1), some('row', 2), own(app, 'freeze', `Up to row ${row + 1}`, () => session.freeze('row', row + 1)), LINE,
    some('col', 0), some('col', 1), some('col', 2), own(app, 'freeze', `Up to column ${colName(col)}`, () => session.freeze('col', col + 1)),
  ];
};

const splitItems = (app: App): MenuItem[] => [
  ...([['Detect automatically', null], ['Comma', ','], ['Semicolon', ';'], ['Full stop', '.'], ['Space', ' '], ['Tab', '\t']] as const).map(([label, separator]) =>
    own(app, 'split', label, () => splitSelection(app.session, separator))),
  item(app, 'splitCustom'),
];

export interface BarMenu {
  name: string;
  items: (app: App) => MenuItem[];
}

export const MENU_BAR: BarMenu[] = [
  {
    name: 'File',
    items: (app) => [
      ...list(app, 'newFile', 'open', 'importFile', 'makeCopy', null),
      { label: 'Download', items: () => list(app, 'downloadCsv', 'downloadPdf') },
      ...list(app, 'renameFile', null, 'saving', null, 'print'),
    ],
  },
  {
    name: 'Edit',
    items: (app) => [
      ...list(app, 'undo', 'redo', null, 'cut', 'copy', 'paste'),
      { label: 'Paste special', items: () => list(app, 'pasteValues', 'pasteFormat', 'pasteTransposed') },
      ...list(app, null, 'find', 'findReplace', null),
      { label: 'Delete', items: () => [...list(app, 'clearContents'), ...list(app, 'deleteRows', 'deleteCols')] },
      item(app, 'selectAll'),
    ],
  },
  {
    name: 'View',
    items: (app) => [
      { label: 'Show', items: () => list(app, 'formulaBar', 'gridlines', 'showFormulas') },
      { label: 'Freeze', items: () => freezeItems(app) },
      LINE,
      { label: 'Zoom', items: () => zoomItems(app) },
    ],
  },
  {
    name: 'Insert',
    items: (app) => [
      { label: 'Rows', items: () => list(app, 'rowsAbove', 'rowsBelow') },
      { label: 'Columns', items: () => list(app, 'colsLeft', 'colsRight') },
      ...list(app, 'addSheet', null, 'chart'),
      { label: 'Function', items: () => functionItems(app) },
      ...list(app, 'link', null, 'checkbox', 'dropdown', null, 'note'),
    ],
  },
  {
    name: 'Format',
    items: (app) => [
      { label: 'Number', items: () => numberItems(app) },
      { label: 'Text', items: () => list(app, 'bold', 'italic', 'underline', 'strike') },
      { label: 'Alignment', items: () => [...alignItems(app), LINE, ...valignItems(app)] },
      { label: 'Wrapping', items: () => wrapItems(app) },
      { label: 'Rotation', items: () => rotateItems(app) },
      LINE,
      { label: 'Font', items: () => fontItems(app) },
      { label: 'Font size', items: () => [...list(app, 'sizeUp', 'sizeDown', null), ...sizeItems(app)] },
      { label: 'Merge cells', items: () => mergeItems(app) },
      ...list(app, null, 'conditional', 'banding', null, 'clearFormat'),
    ],
  },
  {
    name: 'Data',
    items: (app) => {
      const column = colName(app.session.selection.active.col);
      return [
        { label: 'Sort sheet', items: () => [item(app, 'sortSheetUp', { label: `By column ${column}, A to Z` }), item(app, 'sortSheetDown', { label: `By column ${column}, Z to A` })] },
        { label: 'Sort range', items: () => [item(app, 'sortUp', { label: `By column ${column}, A to Z` }), item(app, 'sortDown', { label: `By column ${column}, Z to A` }), item(app, 'sortMore')] },
        ...list(app, null, 'filter', null, 'names', 'rules', null),
        { label: 'Data clean-up', items: () => list(app, 'duplicates', 'trim') },
        { label: 'Split text to columns', items: () => splitItems(app) },
      ];
    },
  },
  { name: 'Help', items: (app) => [{ label: 'Lessons', items: () => lessonItems(app) }, LINE, ...list(app, 'allFunctions', 'shortcuts', 'saving')] },
];

const lessonItems = (app: App): MenuItem[] =>
  LESSONS.map((lesson) => {
    const { id, title, summary, minutes } = lesson;
    return own(app, 'lesson', title, () => void app.files?.openLesson(id), { title: summary, hint: loadProgress(lesson)?.finished ? 'Finished' : `${minutes} min`, checked: app.files?.lesson?.lesson.id === id });
  });

/** The menu of the selected chart. */
export const chartMenu = (app: App): MenuItem[] => list(app, 'editChart', 'downloadChart', 'duplicateChart', null, 'deleteChart');

/** The right-click menu of the grid. */
export const gridMenu = (app: App): MenuItem[] => {
  const { session } = app;
  const { sheet } = session;
  const range = lastRange(session.selection);
  const wholeRows = isFullRows(sheet, range);
  const wholeCols = isFullCols(sheet, range);

  const lineItems = (axis: 'row' | 'col', isWhole: boolean): MenuItem[] => {
    const isRow = axis === 'row';
    const items = isRow ? list(app, 'rowsAbove', 'rowsBelow', 'deleteRows') : list(app, 'colsLeft', 'colsRight', 'deleteCols');
    if (!isWhole) return items;
    const [first, last] = session.selectedLines(axis);
    const noun = isRow ? 'row' : 'column';
    const frozen = isRow ? sheet.frozenRows : sheet.frozenCols;
    return [
      ...items, LINE,
      item(app, isRow ? 'hideRows' : 'hideCols'),
      ...(session.hasHidden(axis) ? [item(app, isRow ? 'showRows' : 'showCols')] : []),
      own(app, `fit-${noun}`, 'Fit to data', () => fitLines(session, axis, Array.from({ length: last - first + 1 }, (_, i) => first + i))),
      LINE,
      ...(frozen === last + 1 ? [] : [own(app, 'freeze', `Freeze up to ${noun} ${isRow ? last + 1 : colName(last)}`, () => session.freeze(axis, last + 1))]),
      ...(frozen ? [own(app, 'freeze', `Unfreeze ${noun}s`, () => session.freeze(axis, 0))] : []),
      ...(isRow ? [] : [LINE, item(app, 'sortSheetUp'), item(app, 'sortSheetDown')]),
    ];
  };

  return [
    ...list(app, 'cut', 'copy', 'paste'),
    { label: 'Paste special', items: () => list(app, 'pasteValues', 'pasteFormat', 'pasteTransposed') },
    LINE,
    ...(wholeCols && !wholeRows ? [] : lineItems('row', wholeRows)),
    ...(wholeCols === wholeRows ? [LINE] : []),
    ...(wholeRows && !wholeCols ? [] : lineItems('col', wholeCols)),
    LINE,
    { ...item(app, 'clearContents', { label: 'Clear contents' }), shortcut: 'Delete' } as MenuItem,
    ...(wholeRows || wholeCols ? [] : list(app, null, 'filter', 'link', 'note', null, 'conditional', 'rules')),
  ];
};

