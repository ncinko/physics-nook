/** Selecting, typing, filling, copying and undoing, without a browser. */
import assert from 'node:assert/strict';
import { cellName, parseCellName } from '../../src/lib/sheets/address.ts';
import type { CellRange } from '../../src/lib/sheets/address.ts';
import { clipHtml, parseTsv, pastedFromHtml, pastedFromText, toTsv } from '../../src/lib/sheets/clipboard.ts';
import type { HtmlCell } from '../../src/lib/sheets/clipboard.ts';
import { applySuggestion, callAt, canInsertRef, checkBrackets, closeBrackets, coloredRefs, cycleAbsolute, paramIndex, suggestAt } from '../../src/lib/sheets/formulaAssist.ts';
import { AxisLayout } from '../../src/lib/sheets/layout.ts';
import { parseFormula } from '../../src/lib/sheets/parser.ts';
import { fromR1C1, refRange, toR1C1 } from '../../src/lib/sheets/rewrite.ts';
import { Session } from '../../src/lib/sheets/session.ts';
import { selectRange } from '../../src/lib/sheets/selection.ts';
import { SHORTCUTS, matchShortcut, shortcutLabel } from '../../src/lib/sheets/shortcuts.ts';
import { applyBorders, applyStyle, mergeSelection, setBanding, unmerge } from '../../src/lib/sheets/formatting.ts';
import { addChart, pasteChart, placeChart } from '../../src/lib/sheets/chartActions.ts';
import { insertCheckboxes, quickSort, setFilterColumn, setRule, toggleFilter, trimSelection } from '../../src/lib/sheets/dataActions.ts';
import { at, tidy, workbookOf } from './helpers.ts';
import type { Cells } from './helpers.ts';

const range = (text: string): CellRange => {
  const { ast } = parseFormula(`=${text}`);
  assert.equal(ast.type, 'ref');
  return refRange(ast as Extract<typeof ast, { type: 'ref' }>);
};
const sessionOf = (cells: Cells = {}): Session => new Session(workbookOf(cells));
const select = (session: Session, text: string): void => session.select(selectRange(range(text)));
const enter = (session: Session, cell: string, text: string): void => {
  session.selectCell(parseCellName(cell)!);
  session.beginEdit(text);
  session.commitEdit('down');
};
const text = (session: Session, cell: string): string => {
  const { row, col } = parseCellName(cell)!;
  return session.textAt(row, col);
};
const active = (session: Session): string => cellName(session.selection.active.row, session.selection.active.col);
const column = (session: Session, cells: string): string[] => {
  const { r1, r2, c1, c2 } = range(cells);
  const out: string[] = [];
  for (let row = r1; row <= r2; row += 1) for (let col = c1; col <= c2; col += 1) out.push(session.shownAt(row, col));
  return out;
};

const layout = (): void => {
  const lines = new AxisLayout(100, 20, new Map([[2, { size: 50 }], [5, { hidden: true }], [6, { hidden: true }], [0, { size: 30, hidden: true }]]));
  let position = 0;
  for (let i = 0; i < 100; i += 1) {
    assert.equal(lines.offset(i), position, `offset of line ${i}`);
    if (lines.size(i)) {
      assert.equal(lines.at(position), i);
      assert.equal(lines.at(position + lines.size(i) - 1), i);
    }
    position += lines.size(i);
  }
  assert.equal(lines.total, position);
  assert.equal(lines.at(-50), 1, 'a hidden first line is passed over');
  assert.equal(lines.at(1e9), 99);
  assert.equal(lines.next(4, 1), 7);
  assert.equal(lines.next(7, -1), 4);
  assert.equal(lines.next(1, -1), 1);
};

const fill = (): void => {
  const series = (cells: Cells, from: string, to: string, out: string): string => {
    const session = sessionOf(cells);
    session.fill(range(from), range(to));
    return column(session, out).join(' | ');
  };
  assert.equal(series({ A1: 1, A2: 2 }, 'A1:A2', 'A1:A5', 'A3:A5'), '3 | 4 | 5');
  assert.equal(series({ A1: 0.1, A2: 0.2 }, 'A1:A2', 'A1:A8', 'A3:A8'), '0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8');
  assert.equal(series({ A1: 5 }, 'A1', 'A1:A3', 'A2:A3'), '5 | 5', 'one number is copied');
  assert.equal(series({ A3: 10, A4: 20 }, 'A3:A4', 'A1:A4', 'A1:A2'), '-10 | 0', 'upwards');
  assert.equal(series({ A1: 1, B1: 3 }, 'A1:B1', 'A1:E1', 'C1:E1'), '5 | 7 | 9');
  assert.equal(series({ A1: 1, A2: 2, A3: 4 }, 'A1:A3', 'A1:A6', 'A4:A6'), '1 | 2 | 4', 'no pattern: repeated');
  assert.equal(series({ A1: 'Trial 1' }, 'A1', 'A1:A3', 'A2:A3'), 'Trial 2 | Trial 3');
  assert.equal(series({ A1: 'Trial 1', A2: 'Trial 3' }, 'A1:A2', 'A1:A4', 'A3:A4'), 'Trial 5 | Trial 7');
  assert.equal(series({ A1: 'T08' }, 'A1', 'A1:A4', 'A2:A4'), 'T09 | T10 | T11');
  assert.equal(series({ A1: 'Mon' }, 'A1', 'A1:A8', 'A7:A8'), 'Sun | Mon');
  assert.equal(series({ A3: 'January' }, 'A3', 'A1:A3', 'A1:A2'), 'November | December');
  assert.equal(series({ A1: 'mass' }, 'A1', 'A1:A3', 'A2:A3'), 'mass | mass');
  assert.equal(series({ A1: '1/30/2024' }, 'A1', 'A1:A4', 'A2:A4'), '1/31/2024 | 2/1/2024 | 2/2/2024');
  assert.equal(series({ A1: '1/31/2024', A2: '3/31/2024' }, 'A1:A2', 'A1:A3', 'A3'), '5/31/2024');
  assert.equal(series({ A1: '1/15/2024', A2: '2/15/2024' }, 'A1:A2', 'A1:A4', 'A3:A4'), '3/15/2024 | 4/15/2024');
  assert.equal(series({ A1: 1, A2: 'x' }, 'A1:A2', 'A1:A6', 'A3:A6'), '1 | x | 1 | x');

  const session = sessionOf({ A1: 2, A2: 3, A3: 4, C1: 10, B1: '=A1*C$1' });
  select(session, 'B1');
  session.autoFill();
  assert.deepEqual([text(session, 'B2'), text(session, 'B3'), text(session, 'B4')], ['=A2*C$1', '=A3*C$1', ''], 'double-click stops at the end of the data beside it');
  assert.equal(at(session.engine, 'B3'), 40);
  session.undo();
  assert.equal(text(session, 'B2'), '');
  select(session, 'A3:A5');
  session.fillToward('down');
  assert.deepEqual(column(session, 'A3:A5'), ['4', '4', '4']);
  select(session, 'D1');
  session.fillToward('right');
  assert.equal(text(session, 'D1'), '10', 'Ctrl+R on one cell copies its neighbour');
};

const typing = (): void => {
  const session = sessionOf();
  enter(session, 'A1', '3');
  assert.equal(active(session), 'A2');
  for (const entry of ['x', 'y', 'z']) {
    session.beginEdit(entry);
    session.commitEdit('right');
  }
  assert.equal(active(session), 'D2');
  session.advance('down');
  assert.equal(active(session), 'A3', 'Enter after Tabs goes back to the first column');
  session.advance('down');
  assert.equal(active(session), 'A4');

  enter(session, 'E1', '=sum(a1, 4');
  assert.equal(text(session, 'E1'), '=SUM(A1, 4)', 'closed and tidied');
  assert.equal(at(session.engine, 'E1'), 7);
  session.selectCell({ row: 0, col: 4 });
  session.beginEdit(null);
  session.type('=9', 2, 2, 'cell');
  session.cancelEdit();
  assert.equal(at(session.engine, 'E1'), 7);
  assert.equal(session.canRedo, false);

  enter(session, 'F1', '$2.50');
  enter(session, 'F2', '=F1*2');
  enter(session, 'F3', '=SUM(F1:F2)');
  assert.deepEqual(column(session, 'F2:F3'), ['5', '$7.50'], 'a sum of dollars is in dollars');
  enter(session, 'G1', '3/1/2024');
  enter(session, 'G2', '=G1+1');
  enter(session, 'G3', '=G2-G1');
  assert.deepEqual(column(session, 'G2:G3'), ['3/2/2024', '1']);

  select(session, 'H1:H3');
  session.beginEdit('=A1*2');
  session.commitToSelection();
  assert.deepEqual(['H1', 'H2', 'H3'].map((cell) => text(session, cell)), ['=A1*2', '=A2*2', '=A3*2']);

  select(session, 'A1:B2');
  for (const expected of ['B1', 'A2', 'B2', 'A1']) {
    session.advance('right');
    assert.equal(active(session), expected);
  }
  session.advance('down');
  assert.equal(active(session), 'A2');
  session.clearSelection();
  assert.deepEqual(column(session, 'A1:B2'), ['', '', '', '']);
  session.undo();
  assert.deepEqual(column(session, 'A1:B2'), ['3', '', 'x', 'y']);
};

const pointing = (): void => {
  const session = sessionOf({ 'My Data!B2': 5 });
  session.selectCell({ row: 0, col: 0 });
  session.beginEdit('=SUM(');
  assert.ok(session.isPointing);
  session.pointAt({ row: 1, col: 1 }, { row: 1, col: 1 });
  session.pointAt({ row: 1, col: 1 }, { row: 3, col: 2 });
  assert.equal(session.edit!.text, '=SUM(B2:C4');
  session.type('=SUM(B2:C4,', 11, 11, 'cell');
  session.showSheet(session.workbook.sheets[1].id);
  session.pointAt({ row: 1, col: 1 }, { row: 1, col: 1 });
  assert.equal(session.edit!.text, "=SUM(B2:C4,'My Data'!B2");
  session.commitEdit('down');
  assert.equal(session.activeSheetId, 's1', 'returns to the sheet it started on');
  assert.equal(text(session, 'A1'), "=SUM(B2:C4,'My Data'!B2)");
  assert.equal(at(session.engine, 'A1'), 5);

  session.selectCell({ row: 4, col: 4 });
  session.beginEdit('=');
  session.pointMove('up');
  session.pointMove('left');
  session.pointMove('down', { extend: true });
  assert.equal(session.edit!.text, '=D4:D5');
  session.cycleAbsolute();
  assert.equal(session.edit!.text, '=$D$4:$D$5');
  assert.equal(session.isPointing, false);
  session.cancelEdit();
};

const assist = (): void => {
  const cycle = (formula: string): string[] => {
    const out: string[] = [];
    let state = { text: formula, caret: formula.length };
    for (let i = 0; i < 4; i += 1) {
      state = cycleAbsolute(state.text, state.caret)!;
      out.push(state.text);
    }
    return out;
  };
  assert.deepEqual(cycle('=2*A1'), ['=2*$A$1', '=2*A$1', '=2*$A1', '=2*A1']);
  assert.deepEqual(cycle('=Data!B2:C3'), ['=Data!$B$2:$C$3', '=Data!B$2:C$3', '=Data!$B2:$C3', '=Data!B2:C3']);
  assert.deepEqual(cycle('=B:B').slice(0, 2), ['=$B:$B', '=B:B']);
  assert.equal(cycleAbsolute('=2*3', 4), null);

  const pointable: [string, boolean][] = [
    ['=', true], ['=A1', false], ['=A1+', true], ['=SUM(', true], ['=SUM(A1,', true], ['=SUM(A1)', false], ['=2', false], ['="a', false], ['=5%', false], ['=A1 ', false], ['text', false], ['=A1:', true],
  ];
  for (const [formula, expected] of pointable) assert.equal(canInsertRef(formula, formula.length), expected, formula);
  assert.equal(canInsertRef('=+3', 1), true);
  assert.equal(canInsertRef('=3', 1), false);

  const call = callAt('=IF(SUM(A1,B2)>3, "a,b", ', 25)!;
  assert.equal(`${call.def.name} ${call.argument}`, 'IF 2');
  assert.equal(callAt('=SUM(1)', 7), null);
  const average = callAt('=AVERAGE(1,2,3,', 15)!;
  assert.ok(paramIndex(average.def, average.argument) >= 0, 'repeating arguments');

  const suggestions = suggestAt('=1+aver', 7, ['Avery'])!;
  assert.deepEqual(suggestions.items.slice(0, 2).map((item) => item.name), ['Avery', 'AVERAGE']);
  assert.deepEqual(applySuggestion('=1+aver', suggestions, suggestions.items[1]), { text: '=1+AVERAGE(', caret: 11 });
  assert.equal(suggestAt('="aver', 6, []), null);
  assert.equal(suggestAt('=A1', 3, []), null);

  assert.equal(closeBrackets('=SUM(ROUND(1.5'), '=SUM(ROUND(1.5))');
  assert.equal(closeBrackets('=SUM({1,2'), '=SUM({1,2})');
  assert.equal(closeBrackets('=1)'), '=1)');
  assert.deepEqual(checkBrackets('=SUM(1))', 0).unmatched, [7]);
  assert.deepEqual(checkBrackets('=SUM((1))', 9).pair, [4, 8]);
  assert.deepEqual(coloredRefs('=A1+$A$1*B2:B3').map((ref) => ref.color), [0, 0, 1]);
};

const clipboard = (): void => {
  const rows = [['a', 'say "hi"', 'two\nlines'], ['', '"quoted"', 'tab\there']];
  assert.deepEqual(parseTsv(toTsv(rows)), rows);
  assert.deepEqual(parseTsv('1\t2\r\n3\t4\r\n'), [['1', '2'], ['3', '4']]);
  assert.deepEqual(parseTsv('5" pipe\t6'), [['5" pipe', '6']]);

  for (const formula of ['=A1+$B$2', '=SUM(C3:$D4)', "='My Data'!A1&\"R1C1\"", '=A:A', '=$2:3', '=LOG10(B2)']) {
    assert.equal(fromR1C1(toR1C1(formula, 4, 4), 4, 4), formula, formula);
  }
  assert.equal(toR1C1('=A1+$B$2', 1, 1), '=R[-1]C[-1]+R2C2');
  assert.equal(fromR1C1('=SUM(R[-2]C[0]:R[-1]C[0])', 5, 1), '=SUM(B4:B5)');
  assert.equal(fromR1C1('=R[-2]C[0]', 0, 0), '=#REF!');

  const session = sessionOf({ A1: 1, A2: 2, B1: '=A1*10', B2: '=A2*10', C1: '50%' });
  select(session, 'B1:B2');
  assert.equal(session.copy(false)!.text, '10\n20');
  select(session, 'D1:E4');
  session.pasteClip();
  assert.deepEqual(['D1', 'E2', 'D3'].map((cell) => text(session, cell)), ['=C1*10', '=D2*10', '=C3*10'], 'repeated to fill the selection');
  select(session, 'G1');
  session.pasteClip('values');
  assert.deepEqual([text(session, 'G1'), text(session, 'G2')], ['10', '20']);
  select(session, 'G5');
  session.pasteClip('transpose');
  assert.deepEqual([text(session, 'G5'), text(session, 'H5')], ['=F5*10', '=G5*10']);
  select(session, 'C1');
  session.copy(false);
  select(session, 'A1');
  session.pasteClip('format');
  assert.deepEqual(column(session, 'A1'), ['100%']);

  const cutting = sessionOf({ A1: 7, B1: '=A1+1', C1: '=B1' });
  select(cutting, 'A1:B1');
  cutting.copy(true);
  select(cutting, 'A5');
  cutting.pasteClip();
  assert.deepEqual(['A1', 'A5', 'B5', 'C1'].map((cell) => text(cutting, cell)), ['', '7', '=A5+1', '=B5'], 'cutting keeps formulas pointing at the same data');
  assert.equal(cutting.clip, null);
  cutting.undo();
  assert.deepEqual(['A1', 'B1', 'C1', 'A5'].map((cell) => text(cutting, cell)), ['7', '=A1+1', '=B1', '']);

  const cell = (content: string, extra: Partial<HtmlCell> = {}): HtmlCell => ({ text: content, colSpan: 1, rowSpan: 1, ...extra });
  const fromSheets = pastedFromHtml([
    [cell('Time (s)', { colSpan: 2 }), cell('x')],
    [cell('3.14', { value: '{"1":3,"3":3.14159}', format: '{"1":2,"2":"0.00"}' }), cell('6.28', { formula: '=R[0]C[-1]*2', value: '{"1":3,"3":6.28318}' }), cell("0123", { value: '{"1":2,"2":"0123"}' })],
  ]);
  const target = sessionOf();
  select(target, 'B2');
  target.pasteCells(fromSheets.cells, 'all', fromSheets.merges);
  assert.deepEqual(target.sheet.merges, [{ r1: 1, c1: 1, r2: 1, c2: 2 }]);
  target.undo();
  assert.deepEqual(target.sheet.merges, []);
  target.redo();
  assert.deepEqual(column(target, 'B2:D3'), ['Time (s)', '', 'x', '3.14', '6.28318', '0123']);
  assert.equal(text(target, 'C3'), '=B3*2');
  assert.equal(at(target.engine, 'B3'), 3.14159, 'the full value comes across');
  select(target, 'A999');
  target.pasteCells(pastedFromText(parseTsv('1\n2\n3\n4')));
  assert.equal(target.sheet.rows, 1002, 'the sheet grows to fit');
  target.undo();
  assert.equal(target.sheet.rows, 1000);

  select(session, 'B1');
  session.copy(false);
  assert.match(clipHtml(session.clip!), /data-sheets-formula="=R\[0\]C\[-1\]\*10"/);
};

const lines = (): void => {
  const session = sessionOf({ A1: 1, A2: 2, A3: 3, A4: 4, B1: '=SUM(A1:A4)', C1: '=A2' });
  const cell = (name: string): string => text(session, name);
  session.selectLines('row', 1, 1);
  session.insertLines('row', 'after');
  assert.deepEqual([cell('A4'), cell('B1'), cell('C1')], ['3', '=SUM(A1:A5)', '=A2']);
  session.undo();
  session.moveLines('row', 1, 1, 4);
  assert.deepEqual(['A1', 'A2', 'A3', 'A4', 'C1'].map(cell), ['1', '3', '4', '2', '=A4']);
  assert.equal(session.sheet.rows, 1000);
  session.undo();
  assert.deepEqual(['A1', 'A2', 'A3', 'A4', 'B1', 'C1'].map(cell), ['1', '2', '3', '4', '=SUM(A1:A4)', '=A2']);
  session.moveLines('row', 3, 3, 0);
  assert.deepEqual(['A1', 'A2', 'A3', 'A4'].map(cell), ['4', '1', '2', '3']);
  session.undo();

  enter(session, 'D1', '=SUBTOTAL(109,A1:A4)');
  assert.equal(at(session.engine, 'D1'), 10);
  session.selectLines('row', 1, 2);
  session.hideLines('row');
  assert.equal(at(session.engine, 'D1'), 5, 'SUBTOTAL leaves out hidden rows');
  session.selectCell({ row: 0, col: 0 });
  session.move('down');
  assert.equal(active(session), 'A4');
  session.selectLines('row', 0, 3);
  session.showLines('row');
  assert.equal(at(session.engine, 'D1'), 10);
  session.resizeLines('row', [2], 60);
  session.freeze('row', 2);
  session.selectLines('row', 0, 0);
  session.deleteLines('row');
  assert.deepEqual([session.sheet.rowInfo.get(1)?.size, session.sheet.frozenRows], [60, 1]);
  session.undo();
  assert.deepEqual([session.sheet.rowInfo.get(2)?.size, session.sheet.frozenRows], [60, 2]);
};

const navigation = (): void => {
  const session = sessionOf({ B2: 1, B3: 2, B4: 3, B8: 4, C2: 5 });
  session.selectCell(parseCellName('B2')!);
  const jumps = ['B4', 'B8', 'B1000'].map((expected) => {
    session.move('down', { jump: true });
    return [active(session), expected];
  });
  for (const [got, expected] of jumps) assert.equal(got, expected);
  session.selectCell(parseCellName('B2')!);
  session.move('down', { jump: true, extend: true });
  assert.equal(session.place, 'B2:B4');
  assert.deepEqual(session.stats(), { count: 3, numbers: 3, sum: 6, average: 2, min: 1, max: 3 });
  session.selectCell(parseCellName('B2')!);
  session.selectAll();
  assert.equal(session.place, 'B2:C4');
  session.selectAll();
  assert.equal(session.place, 'A1:Z1000');
  session.visit('c:c');
  assert.equal(session.place, 'C:C');
  select(session, 'B2:B4');
  assert.ok(session.visit('readings'));
  assert.equal(session.place, 'readings');
  enter(session, 'E1', '=SUM(readings)');
  assert.equal(at(session.engine, 'E1'), 6);
  assert.ok(session.visit('READINGS'));
  assert.equal(session.place, 'readings');
  assert.equal(session.visit('1 bad name'), false);
  assert.ok(session.message);
  assert.equal(session.visit('ZZ9999999'), false);
};

const sheets = (): void => {
  const session = sessionOf({ A1: 1 });
  enter(session, 'B1', '=A1*2');
  session.duplicateSheet('s1');
  assert.equal(session.sheet.name, 'Copy of Sheet1');
  enter(session, 'A1', '50');
  assert.deepEqual([at(session.engine, 'B1', session.activeSheetId), at(session.engine, 'B1')], [100, 2], 'the copy is separate');
  assert.equal(session.renameSheet(session.activeSheetId, 'sheet1'), false);
  assert.match(session.message!, /already/);
  session.deleteSheet(session.activeSheetId);
  assert.equal(session.activeSheetId, 's1');
  session.undo();
  assert.equal(session.workbook.sheets.length, 2);
  assert.equal(at(session.engine, 'B1', session.activeSheetId), 100);
};

const shortcuts = (): void => {
  const press = (key: string, code: string, held = ''): Parameters<typeof matchShortcut>[0] => ({
    key, code, ctrlKey: held.includes('c'), metaKey: held.includes('m'), altKey: held.includes('a'), shiftKey: held.includes('s'),
  });
  assert.equal(matchShortcut(press('z', 'KeyZ', 'c'), false), 'undo');
  assert.equal(matchShortcut(press('Z', 'KeyZ', 'cs'), false), 'redo');
  assert.equal(matchShortcut(press('z', 'KeyZ', 'm'), true), 'undo');
  assert.equal(matchShortcut(press('z', 'KeyW', 'c'), false), 'undo', 'by letter, for other keyboard layouts');
  assert.equal(matchShortcut(press(':', 'Semicolon', 'cs'), false), 'insertTime');
  assert.equal(matchShortcut(press('z', 'KeyZ'), false), null);
  assert.equal(shortcutLabel('pasteValues', false), 'Ctrl+Shift+V');
  assert.equal(shortcutLabel('pasteValues', true), '⌘⇧V');
  for (const mac of [false, true]) {
    const combos = SHORTCUTS.flatMap((shortcut) => ((mac && 'mac' in shortcut && shortcut.mac) || shortcut.keys) as readonly string[]);
    assert.equal(new Set(combos).size, combos.length, 'no key is used twice');
    assert.ok(!combos.some((combo) => /^Mod\+Key[TNW]$/.test(combo)), 'browsers keep these keys');
  }
};

/** Random actions, then every one undone and redone. */
const randomActions = (): void => {
  for (let seed = 1; seed <= 80; seed += 1) {
    let state = seed * 7919;
    const random = (n: number): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return Math.floor((state / 2147483648) * n);
    };
    const session = sessionOf({ A1: 1, A2: 2, A3: 3, B1: '=A1+1', B2: '=SUM(A1:A3)', C1: 'Trial 1', C2: '=B$1&"x"' });
    const spot = () => ({ row: random(8), col: random(6) });
    const block = (): void => session.select(selectRange((({ row, col }) => ({ r1: row, c1: col, r2: row + random(3), c2: col + random(3) }))(spot())));
    const start = tidy(session.workbook);
    const actions: (() => void)[] = [
      () => { session.beginEdit(['5', '=A1*2', '=SUM($A$1:B2)', 'text', '', '12%'][random(6)]); session.commitEdit('right'); },
      () => session.fill(session.selection.ranges[0], { ...session.selection.ranges[0], r2: session.selection.ranges[0].r2 + 1 + random(3) }),
      () => { session.copy(random(2) === 0); block(); session.pasteClip((['all', 'values', 'format', 'transpose'] as const)[random(4)]); },
      () => session.insertLines(random(2) ? 'row' : 'col', random(2) ? 'before' : 'after'),
      () => session.deleteLines(random(2) ? 'row' : 'col'),
      () => { const first = random(5); session.moveLines(random(2) ? 'row' : 'col', first, first + random(3), random(9)); },
      () => session.moveCells(session.selection.ranges[0], spot()),
      () => session.resizeLines(random(2) ? 'row' : 'col', [random(6), 7], 30 + random(90)),
      () => session.hideLines(random(2) ? 'row' : 'col'),
      () => session.showLines(random(2) ? 'row' : 'col'),
      () => session.freeze(random(2) ? 'row' : 'col', random(4)),
      () => session.clearSelection(),
      () => session.defineName('spot'),
      () => session.duplicateSheet(session.activeSheetId),
      () => session.renameSheet(session.activeSheetId, `Run ${random(100)}`),
      () => { if (session.workbook.sheets.length > 1) session.deleteSheet(session.activeSheetId); },
      () => applyStyle(session, [{ bold: true }, { fill: '#ff0000' }, { size: 18 }, { wrap: 'wrap' as const }][random(4)]),
      () => applyBorders(session, (['all', 'outer', 'left', 'none'] as const)[random(4)], { style: 'thin', color: '#000000' }),
      () => mergeSelection(session, (['all', 'horizontal', 'vertical'] as const)[random(3)]),
      () => unmerge(session),
      () => toggleFilter(session),
      () => setFilterColumn(session, session.sheet.filter?.range.c1 ?? 0, random(2) ? { hidden: ['2', '3', ''] } : null),
      () => quickSort(session, random(2) === 0),
      () => { addChart(session); },
      () => { const [chart] = session.sheet.charts; if (chart) placeChart(session, chart.id, { x: random(900), y: random(500), width: 300, height: 200 }, 'move chart'); },
      () => { const [chart] = session.sheet.charts; if (chart) pasteChart(session, chart, session.activeSheetId); },
      () => setBanding(session, session.selection.ranges[0], random(3) ? { header: null, first: '#ffffff', second: '#eeeeee' } : null),
      () => session.run('rule', {
        type: 'setFeatures', sheetId: session.activeSheetId,
        features: { formats: [{ id: 'f', ranges: session.selection.ranges, type: 'single', condition: { kind: 'custom', values: ['=A$1>B2'] }, style: { bold: true } }] },
      }),
      () => setRule(session, session.selection.ranges[0], random(2) ? { type: 'range', source: '=$A$1:$B$3', strict: false } : null),
      () => insertCheckboxes(session),
      () => trimSelection(session),
    ];
    for (let i = 0; i < 30; i += 1) {
      block();
      actions[random(actions.length)]();
    }
    const end = tidy(session.workbook);
    while (session.canUndo) session.undo();
    assert.deepEqual(tidy(session.workbook), start, `seed ${seed}: undoing everything`);
    while (session.canRedo) session.redo();
    assert.deepEqual(tidy(session.workbook), end, `seed ${seed}: redoing everything`);
    const { values } = snapshot(session);
    session.engine.rebuild();
    assert.deepEqual(snapshot(session).values, values, `seed ${seed}: values match a fresh calculation`);
  }
};

const snapshot = (session: Session): { values: unknown[] } => ({
  values: session.workbook.sheets.flatMap((sheet) =>
    Array.from({ length: 300 }, (_, i) => at(session.engine, cellName(Math.floor(i / 12), i % 12), sheet.id))),
});

export const runSessionTests = (): void => {
  layout();
  fill();
  typing();
  pointing();
  assist();
  clipboard();
  lines();
  navigation();
  sheets();
  shortcuts();
  randomActions();
};
