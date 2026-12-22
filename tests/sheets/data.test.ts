/** Formats, merges, filters, sorting, input rules and the other data tools. */
import assert from 'node:assert/strict';
import { cellKey, parseCellName } from '../../src/lib/sheets/address.ts';
import type { CellRange } from '../../src/lib/sheets/address.ts';
import { pastedFromHtml } from '../../src/lib/sheets/clipboard.ts';
import { conditionProblem, meets } from '../../src/lib/sheets/conditions.ts';
import type { Condition } from '../../src/lib/sheets/conditions.ts';
import { parseCsv, toCsv } from '../../src/lib/sheets/csv.ts';
import {
  dropDuplicates, findAll, insertCheckboxes, quickFunction, rangesFromText, quickSort, replaceMatches, setFilterColumn, setRule, sortBy, splitSelection, toggleCheckboxes,
  toggleFilter, trimSelection,
} from '../../src/lib/sheets/dataActions.ts';
import { filterChoices, findPattern } from '../../src/lib/sheets/dataTools.ts';
import type { FindOptions } from '../../src/lib/sheets/dataTools.ts';
import { activeStyle, applyBorders, applyStyle, cleanLink, clearFormat, mergeSelection, paintFormat, pickUpFormat, setBanding, setFeature, setLink, setNote, stepDecimals, toggleStyle, unmerge } from '../../src/lib/sheets/formatting.ts';
import { expandRange, isCovered } from '../../src/lib/sheets/merges.ts';
import { parseFormula } from '../../src/lib/sheets/parser.ts';
import { refRange } from '../../src/lib/sheets/rewrite.ts';
import { selectRange } from '../../src/lib/sheets/selection.ts';
import { Session } from '../../src/lib/sheets/session.ts';
import { changeDecimals, patchStyle, wrapText } from '../../src/lib/sheets/styles.ts';
import { choicesOf, fixedRange } from '../../src/lib/sheets/validation.ts';
import { parseWorkbook, serializeWorkbook } from '../../src/lib/sheets/workbook.ts';
import type { Cell } from '../../src/lib/sheets/workbook.ts';
import { at, tidy, workbookOf } from './helpers.ts';
import type { Cells } from './helpers.ts';

const range = (text: string): CellRange => {
  const { ast } = parseFormula(`=${text}`);
  assert.equal(ast.type, 'ref');
  return refRange(ast as Extract<typeof ast, { type: 'ref' }>);
};
const sessionOf = (cells: Cells = {}): Session => new Session(workbookOf(cells));
const select = (session: Session, text: string): void => session.select(selectRange(range(text)));
const cell = (session: Session, name: string): Cell | undefined => {
  const { row, col } = parseCellName(name)!;
  return session.sheet.cells.get(cellKey(row, col));
};
const shown = (session: Session, cells: string): string => {
  const { r1, r2, c1, c2 } = range(cells);
  const out: string[] = [];
  for (let row = r1; row <= r2; row += 1) for (let col = c1; col <= c2; col += 1) out.push(session.shownAt(row, col));
  return out.join(' | ');
};
const enter = (session: Session, name: string, text: string): boolean => {
  session.selectCell(parseCellName(name)!);
  session.beginEdit(text);
  return session.commitEdit();
};
/** Runs a change, then checks that undo and redo return exactly to each side of it. */
const reversible = (session: Session, change: () => void): void => {
  const before = tidy(session.workbook);
  const history = session.canUndo;
  change();
  const after = tidy(session.workbook);
  assert.notDeepEqual(after, before, 'the change did something');
  session.undo();
  assert.deepEqual(tidy(session.workbook), before);
  assert.equal(session.canUndo, history, 'one step of undo');
  session.redo();
  assert.deepEqual(tidy(session.workbook), after);
};

const styles = (): void => {
  const session = sessionOf({ A1: 1.5, A2: 2, B1: 'x' });
  select(session, 'A1:B2');
  reversible(session, () => toggleStyle(session, 'bold'));
  assert.equal(cell(session, 'B2')!.style!.bold, true, 'empty cells keep a format');
  assert.equal(at(session.engine, 'A1'), 1.5);
  toggleStyle(session, 'bold');
  assert.equal(cell(session, 'B2'), undefined, 'nothing is left behind');
  applyStyle(session, { fill: '#ff0000', align: 'center' });
  session.clearSelection();
  assert.equal(cell(session, 'A1')!.style!.fill, '#ff0000', 'Delete keeps the format');
  assert.equal(at(session.engine, 'A1'), null);
  reversible(session, () => clearFormat(session));
  assert.equal(session.sheet.cells.size, 0);

  assert.equal(changeDecimals(undefined, 1, 9.8), '0.00');
  assert.equal(changeDecimals(undefined, -1, 9.81), '0.0');
  assert.equal(changeDecimals('0.00%', 1, null), '0.000%');
  assert.equal(changeDecimals('0', 1, null), '0.0');
  assert.equal(changeDecimals('#,##0', 1, null), '#,##0.0');
  assert.equal(changeDecimals('0.0', -1, null), '0');
  assert.equal(changeDecimals('0', -1, null), '0');
  assert.equal(changeDecimals('0.00E+00', -1, null), '0.0E+00');
  assert.equal(changeDecimals('0E+00', 1, null), '0.0E+00');
  assert.equal(changeDecimals('$#,##0.00;($#,##0.00)', -1, null), '$#,##0.0;($#,##0.0)');
  assert.equal(changeDecimals('m/d/yyyy', 1, null), null);
  const numbers = sessionOf({ A1: 9.80665 });
  stepDecimals(numbers, -1);
  assert.equal(shown(numbers, 'A1'), '9.8067');
  assert.equal(at(numbers.engine, 'A1'), 9.80665, 'the value is not rounded');

  assert.deepEqual(patchStyle({ bold: true }, { bold: null }), undefined);
  assert.deepEqual(wrapText('one two three', 7, (text) => text.length), ['one two', 'three']);
  assert.deepEqual(wrapText('abcdefgh', 3, (text) => text.length), ['abc', 'def', 'gh']);
  assert.deepEqual(wrapText('a\nb', 9, (text) => text.length), ['a', 'b']);
  assert.deepEqual(wrapText('', 9, (text) => text.length), ['']);

  const text = sessionOf();
  applyStyle(text, { numberFormat: '@' });
  enter(text, 'A1', '=1+1');
  assert.equal(at(text.engine, 'A1'), '=1+1', 'plain text cells take formulas as text');
  enter(text, 'A1', '007');
  assert.equal(text.textAt(0, 0), '007');
};

const borders = (): void => {
  const session = sessionOf();
  const thin = { style: 'thin', color: '#000000' } as const;
  select(session, 'B2:C3');
  reversible(session, () => applyBorders(session, 'outer', thin));
  assert.deepEqual(cell(session, 'B2')!.style!.borders, { top: thin, left: thin });
  assert.deepEqual(cell(session, 'C3')!.style!.borders, { right: thin, bottom: thin });
  select(session, 'D2');
  const thick = { style: 'thick', color: '#ff0000' } as const;
  reversible(session, () => applyBorders(session, 'left', thick));
  assert.deepEqual(cell(session, 'C2')!.style!.borders, { top: thin }, 'the shared edge is kept once');
  select(session, 'B2:D3');
  applyBorders(session, 'none', thin);
  assert.equal(session.sheet.cells.size, 0);
  applyBorders(session, 'inner', thin);
  assert.deepEqual(cell(session, 'B2')!.style!.borders, { right: thin, bottom: thin });
};

const merging = (): void => {
  const session = sessionOf({ B2: 5, C3: 'lost', E1: 1 });
  select(session, 'A1:C3');
  reversible(session, () => mergeSelection(session, 'all'));
  assert.equal(at(session.engine, 'A1'), 5, 'the first value moves to the corner');
  assert.equal(at(session.engine, 'C3'), null);
  assert.equal(session.hasMany, false, 'a merge counts as one cell');
  session.selectCell({ row: 1, col: 1 });
  assert.deepEqual(session.selection.active, { row: 0, col: 0 });
  session.move('right');
  assert.deepEqual(session.selection.active, { row: 0, col: 3 }, 'one step leaves the merge');
  session.move('left');
  assert.deepEqual(session.selection.active, { row: 0, col: 0 });
  session.advance('down');
  assert.deepEqual(session.selection.active, { row: 3, col: 0 });
  select(session, 'C3:D4');
  assert.deepEqual(session.selection.ranges, [range('A1:D4')], 'a selection never cuts through a merge');

  select(session, 'A2:A2');
  session.selectLines('row', 1, 1);
  reversible(session, () => session.insertLines('row', 'before', 1));
  assert.equal(session.sheet.merges.length, 1);
  const { r1, r2 } = session.sheet.merges[0];
  assert.equal(r2 - r1, session.sheet.merges[0].r1 === 0 ? 3 : 2);
  session.undo();
  select(session, 'A1');
  assert.match(session.copy(false)!.html, /colspan="3"/);
  session.selectCell({ row: 9, col: 5 });
  reversible(session, () => session.pasteClip());
  assert.deepEqual(session.sheet.merges[1], range('F10:H12'), 'a copy is merged too');
  select(session, 'F10');
  reversible(session, () => unmerge(session));
  assert.equal(session.sheet.merges.length, 1);
  assert.equal(isCovered(session.sheet.merges, 1, 1), true);
  assert.deepEqual(expandRange([range('A1:B2'), range('B3:C3')], range('B2:B3')), range('A1:C3'));

  select(session, 'A5:C6');
  mergeSelection(session, 'horizontal');
  assert.equal(session.sheet.merges.length, 3);
  session.moveCells(range('A5:C6'), { row: 19, col: 0 });
  assert.deepEqual(session.sheet.merges.slice(1), [range('A20:C20'), range('A21:C21')], 'moved with their cells');
};

const table: Cells = {
  A1: 'Trial', B1: 'Time', C1: 'Double', A2: 'b', B2: 3, C2: '=B2*2', A3: 'a', B3: 1, C3: '=B3*2', A4: 'c', B4: 3, C4: '=B4*2', A5: 'd', B5: 2, C5: '=B5*2',
};

const sorting = (): void => {
  const session = sessionOf(table);
  session.selectCell({ row: 2, col: 1 });
  reversible(session, () => quickSort(session, true));
  assert.equal(shown(session, 'A1:A5'), 'Trial | a | d | b | c', 'headings stay, and equal rows keep their order');
  assert.equal(shown(session, 'C2:C5'), '2 | 4 | 6 | 6', 'formulas follow their rows');
  sortBy(session, range('A2:C5'), [{ col: 1, ascending: false }, { col: 0, ascending: false }], false);
  assert.equal(shown(session, 'A2:A5'), 'c | b | d | a');
};

const filtering = (): void => {
  const session = sessionOf({ ...table, E1: '=SUBTOTAL(9, B2:B5)', E2: '=SUM(B2:B5)' });
  session.selectCell({ row: 1, col: 1 });
  reversible(session, () => toggleFilter(session));
  assert.deepEqual(session.sheet.filter!.range, range('A1:C5'));
  assert.deepEqual(filterChoices(session.engine, 's1', session.sheet.filter!, 1), [{ shown: '1', count: 1 }, { shown: '2', count: 1 }, { shown: '3', count: 2 }]);
  reversible(session, () => setFilterColumn(session, 1, { hidden: ['3'] }));
  assert.equal(at(session.engine, 'E1'), 3, 'SUBTOTAL skips filtered rows');
  assert.equal(at(session.engine, 'E2'), 9);
  assert.equal(session.shape.rows.size(1), 0);
  select(session, 'B2:B5');
  assert.equal(session.stats()!.sum, 3, 'so do the figures at the bottom');
  assert.equal(session.copy(false)!.text, '1\n2');
  session.selectCell({ row: 0, col: 8 });
  session.pasteClip();
  assert.equal(shown(session, 'I1:I3'), '1 | 2 | ');
  assert.deepEqual(filterChoices(session.engine, 's1', session.sheet.filter!, 0).map((choice) => choice.shown), ['a', 'd']);
  reversible(session, () => setFilterColumn(session, 0, { condition: { kind: 'textIs', values: ['A'] } }));
  assert.equal(at(session.engine, 'E1'), 1);
  reversible(session, () => toggleFilter(session));
  assert.equal(at(session.engine, 'E1'), 9);
  assert.equal(session.sheet.rowInfo.size, 0);
};

const conditions = (): void => {
  const test = (kind: Condition['kind'], values: string[], value: number | string | null): boolean => meets({ kind, values }, value, value === null ? '' : String(value));
  assert.equal(test('greater', ['2'], 3), true);
  assert.equal(test('greater', ['2'], 'x'), false);
  assert.equal(test('between', ['5', '1'], 3), true);
  assert.equal(test('notBetween', ['1', '5'], 3), false);
  assert.equal(test('greater', ['1/1/2024'], 45361), true);
  assert.equal(test('textContains', ['ell'], 'Hello'), true);
  assert.equal(test('empty', [], null), true);
  assert.equal(test('equal', ['3'], 3), true);
  assert.equal(test('notEqual', ['a'], 'A'), false);
  assert.equal(conditionProblem({ kind: 'greater', values: ['abc'] }), 'Enter a number or a date.');
  assert.equal(conditionProblem({ kind: 'custom', values: ['A1>2'] }), 'A custom formula starts with =.');
  assert.equal(conditionProblem({ kind: 'between', values: ['1', '2'] }), null);
  assert.equal(conditionProblem({ kind: 'between', values: ['1'] }), 'Enter a value.');
};

const conditionalFormats = (): void => {
  const session = sessionOf({ A1: 1, A2: 5, A3: 9, B1: 4 });
  reversible(session, () => setFeature(session, 'rule', {
    formats: [{ id: 'f1', ranges: [range('A1:A3')], type: 'single', condition: { kind: 'custom', values: ['=A1>$B$1'] }, style: { fill: '#00ff00' } }],
  }));
  const fills = (): (string | undefined)[] => [0, 1, 2].map((row) => session.conditionalStyle(row, 0)?.fill);
  assert.deepEqual(fills(), [undefined, '#00ff00', '#00ff00'], 'references move with each cell');
  enter(session, 'B1', '6');
  assert.deepEqual(fills(), [undefined, undefined, '#00ff00']);
  session.selectLines('col', 1, 1);
  reversible(session, () => session.insertLines('col', 'before', 1));
  const [format] = session.sheet.formats;
  assert.ok(format.type === 'single');
  assert.deepEqual(format.condition.values, ['=A1>$C$1'], 'rules follow inserted columns');
  assert.deepEqual(fills(), [undefined, undefined, '#00ff00']);
  session.renameSheet('s1', 'Data');

  setFeature(session, 'scale', { formats: [{ id: 'f2', ranges: [range('A1:A3')], type: 'scale', min: { at: 'min', color: '#000000' }, max: { at: 'max', color: '#ffffff' } }] });
  assert.deepEqual(fills(), ['#000000', '#808080', '#ffffff']);
  setFeature(session, 'scale', { formats: [] });
  setBanding(session, range('A1:B3'), { header: '#111111', first: '#222222', second: '#333333' });
  assert.deepEqual(fills(), ['#111111', '#222222', '#333333']);
};

const rules = (): void => {
  const session = sessionOf({ D1: 'red', D2: 'blue', D3: 'red' });
  reversible(session, () => setRule(session, range('A1:A3'), { type: 'condition', strict: true, condition: { kind: 'between', values: ['0', '10'] } }));
  assert.equal(enter(session, 'A1', '12'), false, 'refused');
  assert.match(session.message!, /is between 0 and 10/);
  session.cancelEdit();
  assert.equal(at(session.engine, 'A1'), null);
  assert.equal(enter(session, 'A1', '7'), true);
  assert.equal(enter(session, 'A2', '=A1*3'), false, 'a formula is judged by its result');
  session.cancelEdit();
  const list = { type: 'range', source: '=$D$1:$D$3', strict: true } as const;
  setRule(session, range('B1'), list);
  assert.deepEqual(choicesOf(session.engine, 's1', list), ['red', 'blue']);
  assert.equal(enter(session, 'B1', 'green'), false);
  session.cancelEdit();
  assert.equal(enter(session, 'B1', 'Blue'), true);
  session.selectLines('row', 0, 0);
  session.insertLines('row', 'before', 1);
  const moved = cell(session, 'B2')!.rule!;
  assert.ok(moved.type === 'range');
  assert.equal(moved.source, '=$D$2:$D$4', 'the source follows its cells');

  select(session, 'F1:F3');
  reversible(session, () => insertCheckboxes(session));
  assert.equal(at(session.engine, 'F2'), false);
  reversible(session, () => toggleCheckboxes(session));
  assert.equal(at(session.engine, 'F3'), true);
  session.clearSelection();
  assert.equal(at(session.engine, 'F3'), false, 'Delete clears the tick first');
  session.clearSelection();
  assert.equal(cell(session, 'F3'), undefined, 'and then the box');
};

const locks = (): void => {
  const session = sessionOf({ A1: 1, B1: 2 });
  session.run('lock', { type: 'setFeatures', sheetId: 's1', features: { locks: [{ range: range('A1:A5'), message: 'These are the readings.' }] } });
  assert.equal(enter(session, 'A1', '5'), true);
  assert.equal(at(session.engine, 'A1'), 1);
  assert.equal(session.message, 'These are the readings.');
  assert.equal(enter(session, 'B1', '5'), true);
  assert.equal(at(session.engine, 'B1'), 5);
  session.selectLines('row', 0, 0);
  session.deleteLines('row');
  assert.equal(at(session.engine, 'A1'), 1, 'a locked row cannot be deleted');
  session.insertLines('row', 'before', 1);
  assert.deepEqual(session.sheet.locks[0].range, range('A2:A6'), 'locks move with rows');
  session.ignoreLocks = true;
  enter(session, 'A2', '9');
  assert.equal(at(session.engine, 'A2'), 9, 'a lesson may change them itself');
};

const cleaning = (): void => {
  const session = sessionOf({ A1: 'k', B1: 'v', A2: 'x', B2: 1, A3: 'X', B3: 1, A4: 'y', B4: 2, A5: 'x', B5: 1 });
  reversible(session, () => dropDuplicates(session, range('A1:B5'), [0, 1], true));
  assert.equal(shown(session, 'A1:B5'), 'k | v | x | 1 | y | 2 |  |  |  | ');
  assert.equal(session.message, null, 'undo and redo clear the message');
  enter(session, 'D1', '  two   words ');
  select(session, 'D1:D2');
  reversible(session, () => trimSelection(session));
  assert.equal(at(session.engine, 'D1'), 'two words');
  enter(session, 'E1', '1.5, 2.5, x');
  select(session, 'E1');
  reversible(session, () => splitSelection(session, null));
  assert.equal(shown(session, 'E1:G1'), '1.5 | 2.5 | x');
  assert.equal(at(session.engine, 'E1'), 1.5, 'pieces that look like numbers are numbers');

  const wide = sessionOf({ Z1: 'a;b;c' });
  select(wide, 'Z1');
  reversible(wide, () => splitSelection(wide, ';'));
  assert.equal(wide.sheet.cols, 28);
};

const finding = (): void => {
  const session = sessionOf({ A1: 'mass (kg)', A2: 'Mass', B1: '=1+2', B2: 3, C1: 'a$b', 'Two!A1': 'mass' });
  const options: FindOptions = { text: 'mass', matchCase: false, entire: false, regex: false, formulas: false };
  assert.equal(findAll(session, options, false, null).length, 2);
  assert.equal(findAll(session, options, true, null).length, 3);
  assert.equal(findAll(session, { ...options, matchCase: true }, false, null).length, 1);
  assert.equal(findAll(session, { ...options, entire: true }, false, null).length, 1);
  assert.equal(findAll(session, { ...options, text: '3' }, false, null).length, 2, 'results of formulas count');
  assert.equal(findAll(session, { ...options, text: '1+' }, false, null).length, 0);
  assert.equal(findAll(session, { ...options, text: '1+', formulas: true }, false, null).length, 1);
  assert.equal(findPattern({ ...options, text: '(', regex: true }), null);
  reversible(session, () => assert.equal(replaceMatches(session, findAll(session, options, true, null), options, '$&m'), 3));
  assert.equal(at(session.engine, 'A1'), '$&m (kg)', 'replacements are plain text');
  const byPattern = { ...options, text: '(\\w)\\$(\\w)', regex: true };
  replaceMatches(session, findAll(session, byPattern, false, null), byPattern, '$2-$1');
  assert.equal(at(session.engine, 'C1'), 'b-a');
  const three = { ...options, text: '3' };
  assert.equal(replaceMatches(session, findAll(session, three, false, null), three, '4'), 1, 'only what was typed can change');
  assert.equal(at(session.engine, 'B2'), 4);
};

const files = (): void => {
  assert.deepEqual(parseCsv('a,b\r\n"x, ""y""","line\nbreak"\r\n1,2\r\n'), [['a', 'b'], ['x, "y"', 'line\nbreak'], ['1', '2']]);
  assert.deepEqual(parseCsv('\uFEFFa\tb\n1,5\t2'), [['a', 'b'], ['1,5', '2']]);
  assert.deepEqual(parseCsv('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv(''), []);
  const rows = [['a "b"', 'c,d'], ['', 'e\nf']];
  assert.deepEqual(parseCsv(toCsv(rows)), rows);

  const session = sessionOf(table);
  select(session, 'A1:C1');
  toggleStyle(session, 'bold');
  mergeSelection(session, 'all');
  setNote(session, 'A note');
  const saved = serializeWorkbook(session.workbook);
  assert.equal(serializeWorkbook(parseWorkbook(saved)), saved);
  const copy = new Session(parseWorkbook(saved));
  assert.equal(cell(copy, 'A1')!.note, 'A note');
  assert.equal(activeStyle(copy).bold, true);
  assert.equal(at(copy.engine, 'C2'), 6);
};

const extras = (): void => {
  assert.equal(cleanLink('example.com'), 'https://example.com');
  assert.equal(cleanLink('http://example.com/a?b=1'), 'http://example.com/a?b=1');
  assert.equal(cleanLink('javascript:alert(1)'), null);
  assert.equal(cleanLink('data:text/html,x'), null);
  assert.equal(cleanLink('mailto:a@example.com'), 'mailto:a@example.com');
  assert.equal(cleanLink('hello'), null);

  const session = sessionOf({ A1: 1, A2: 2, A3: 3, B1: 4 });
  reversible(session, () => setNote(session, ' Zeroed the scale '));
  assert.equal(cell(session, 'A1')!.note, 'Zeroed the scale');
  reversible(session, () => setLink(session, 'https://example.com', 'Site'));
  assert.equal(at(session.engine, 'A1'), 'Site');
  session.clearSelection();
  assert.deepEqual(Object.keys(cell(session, 'A1')!), ['note'], 'Delete removes the link and keeps the note');
  session.undo();
  session.undo();
  select(session, 'A1:B3');
  reversible(session, () => quickFunction(session, 'SUM'));
  assert.equal(shown(session, 'A4:B4'), '6 | 4');
  session.selectCell({ row: 0, col: 2 });
  quickFunction(session, 'AVERAGE');
  assert.equal(session.edit!.text, '=AVERAGE(A1:B1');
  session.cancelEdit();

  select(session, 'A1');
  applyStyle(session, { fill: '#123456' });
  pickUpFormat(session);
  select(session, 'B1:B3');
  reversible(session, () => paintFormat(session));
  assert.equal(cell(session, 'B3')!.style!.fill, '#123456');
  assert.equal(session.roller, null);
};

const typedRanges = (): void => {
  const session = new Session();
  assert.deepEqual(rangesFromText(session, 'B2:B4, d1'), [{ r1: 1, c1: 1, r2: 3, c2: 1 }, { r1: 0, c1: 3, r2: 0, c2: 3 }]);
  assert.equal(rangesFromText(session, 'A:A')![0].r2, session.sheet.rows - 1);
  assert.equal(rangesFromText(session, 'Sheet1!A1')!.length, 1);
  for (const wrong of ['', 'A1,', 'A1+1', 'Other!A1', '(A1', 'A999999']) assert.equal(rangesFromText(session, wrong), null, wrong);
  assert.equal(fixedRange('d1:d5'), '$D$1:$D$5');
  assert.equal(fixedRange("'My data'!d1:$d$5"), "'My data'!$D$1:$D$5");
  assert.equal(fixedRange('D:D'), '$D:$D');
  assert.equal(fixedRange('SUM(A1)'), null);

  // Excel's text format keeps 007 as it is.
  const { cells } = pastedFromHtml([[{ text: '007', colSpan: 1, rowSpan: 1, style: { numberFormat: '@' } }, { text: '2.3', colSpan: 1, rowSpan: 1, excelNumber: '2.345', style: { numberFormat: '0.0' } }]]);
  assert.deepEqual(cells[0].map((pasted) => pasted.cell), [{ v: '007', style: { numberFormat: '@' } }, { v: 2.345, style: { numberFormat: '0.0' } }]);
};

export const runDataTests = (): void => {
  styles();
  borders();
  merging();
  sorting();
  filtering();
  conditions();
  conditionalFormats();
  rules();
  locks();
  cleaning();
  finding();
  files();
  extras();
  typedRanges();
};
