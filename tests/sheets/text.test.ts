/** Parsing, rewriting references, number formats and reading typed input. */
import assert from 'node:assert/strict';
import { colIndex, colName, parseCellName, quoteSheetName } from '../../src/lib/sheets/address.ts';
import { formatGeneral, formatNumber, formatTextValue } from '../../src/lib/sheets/numberFormat.ts';
import { FormulaSyntaxError, parseFormula, tokenize } from '../../src/lib/sheets/parser.ts';
import { parseInput, parseNumberText } from '../../src/lib/sheets/parseInput.ts';
import { adjustFormula, deleteSheetInFormula, moveRefs, normalizeFormula, renameSheetInFormula, shiftFormula } from '../../src/lib/sheets/rewrite.ts';
import { cellFromInput, editText } from '../../src/lib/sheets/workbook.ts';

export const runTextTests = (): void => {
  // --- Addresses ---
  for (const [index, name] of [[0, 'A'], [25, 'Z'], [26, 'AA'], [701, 'ZZ'], [702, 'AAA']] as const) {
    assert.equal(colName(index), name);
    assert.equal(colIndex(name), index);
  }
  assert.deepEqual(parseCellName('$b$12'), { row: 11, col: 1 });
  assert.equal(parseCellName('A0'), null);
  assert.equal(quoteSheetName("Bob's data"), "'Bob''s data'");
  assert.equal(quoteSheetName('A1'), "'A1'");

  // --- Tokens ---
  assert.deepEqual(
    tokenize("=LOG10(A1)+'My Sheet'!$B$2:C+rate*2e3").map((token) => `${token.type}:${token.text}`),
    ['function:LOG10', 'punct:(', 'ref:A1', 'punct:)', 'op:+', "ref:'My Sheet'!$B$2:C", 'op:+', 'name:rate', 'op:*', 'number:2e3'],
  );
  assert.equal(tokenize('=A1:INDEX(B1,2)').map((token) => token.text).join(' '), 'A1 : INDEX ( B1 , 2 )');
  assert.equal(tokenize('="open').at(-1)!.type, 'bad', 'a half-typed formula still splits into tokens');
  assert.equal(parseFormula("='It''s'!A1").refs[0].sheet, "It's");

  for (const [formula, message] of [
    ['=SUM(A1', /closing bracket/], ['=SUM(A1))', /no opening/], ['=2 m', /not expected/], ['=1+', /too soon/],
    ['="a', /quotation mark/], ['=“a”', /curly/], ['=', /empty/], ['=A1 B1', /comma or an operator/],
  ] as const) {
    assert.throws(() => parseFormula(formula), (error: Error) => error instanceof FormulaSyntaxError && message.test(error.message), formula);
  }

  // --- Fill and copy ---
  assert.equal(shiftFormula('=A1+$A1+A$1+$A$1', 1, 1), '=B2+$A2+B$1+$A$1');
  assert.equal(shiftFormula('=SUM( b2:B$5 ) * Data!C1', 2, 0), '=SUM( B4:B$5 ) * Data!C3', 'spacing is kept');
  assert.equal(shiftFormula('=A:A+2:2', 1, 1), '=B:B+3:3');
  assert.equal(shiftFormula('=A1+B5', -1, 0), '=#REF!+B4');
  assert.equal(shiftFormula('="A1"&LOG10(A1)', 1, 0), '="A1"&LOG10(A2)', 'text and function names are not references');

  // --- Inserting and deleting ---
  const adjust = (formula: string, axis: 'row' | 'col', at: number, count: number, home = 'Sheet1') =>
    adjustFormula(formula, home, 'Sheet1', axis, at, count);
  assert.equal(adjust('=SUM(A1:A10)', 'row', 4, 2), '=SUM(A1:A12)');
  assert.equal(adjust('=SUM(A1:A10)', 'row', 0, 1), '=SUM(A2:A11)');
  assert.equal(adjust('=SUM(A1:A10)', 'row', 10, 1), '=SUM(A1:A10)', 'a row below the range is outside it');
  assert.equal(adjust('=SUM($A$1:A10)', 'row', 4, -3), '=SUM($A$1:A7)');
  assert.equal(adjust('=SUM(A5:A10)', 'row', 2, -4), '=SUM(A3:A6)');
  assert.equal(adjust('=SUM(A5:A6)+A9', 'row', 4, -2), '=SUM(#REF!)+A7');
  assert.equal(adjust('=A:B+3:3', 'col', 1, 1), '=A:C+3:3');
  assert.equal(adjust('=A2:A', 'row', 0, 1), '=A3:A');
  assert.equal(adjust('=A5+Sheet1!A5', 'row', 0, 1, 'Other'), '=A5+Sheet1!A6', 'only that sheet changes');

  // --- Cut and paste, sheets ---
  const move = { fromSheet: 'Sheet1', range: { r1: 0, c1: 0, r2: 2, c2: 0 }, toSheet: 'Sheet1', dRow: 5, dCol: 1 };
  assert.equal(moveRefs('=A1+SUM(A1:A3)+SUM(A1:A9)+$A$2', 'Sheet1', 'Sheet1', move), '=B6+SUM(B6:B8)+SUM(A1:A9)+$B$7');
  const across = { ...move, toSheet: 'Data' };
  assert.equal(moveRefs('=A1+C1', 'Sheet1', 'Sheet1', across), '=Data!B6+C1');
  assert.equal(moveRefs('=A1+C1', 'Sheet1', 'Data', across), '=B6+Sheet1!C1');
  assert.equal(renameSheetInFormula('=Data!A1+Other!A1', 'data', 'My Data'), "='My Data'!A1+Other!A1");
  assert.equal(deleteSheetInFormula('=SUM(Data!A1:A3)+A1', 'Data'), '=SUM(#REF!)+A1');
  assert.equal(normalizeFormula('=sum(a1:b2, "a1") + true'), '=SUM(A1:B2, "a1") + TRUE');

  // --- Typed input ---
  const reads = (text: string, v: unknown, format?: string): void => {
    const input = parseInput(text);
    assert.deepEqual([input?.v, input?.format], [v, format], `typing ${text}`);
  };
  reads('12.5', 12.5);
  reads('-.5', -0.5);
  reads('1.5e3', 1500, '0.00E+00');
  reads('5%', 0.05, '0%');
  reads('5.1%', 0.051, '0.00%');
  reads('$1,200.50', 1200.5, '$#,##0.00');
  reads('1,234', 1234, '#,##0');
  reads('1,23', '1,23');
  reads('3/14/2024', 45365, 'm/d/yyyy');
  reads('2024-03-14', 45365, 'yyyy-mm-dd');
  reads('14 Mar 2024', 45365, 'd-mmm-yyyy');
  reads('March 14, 2024', 45365, 'mmm d, yyyy');
  reads('2/30/2024', '2/30/2024');
  reads('6:00 PM', 0.75, 'h:mm am/pm');
  reads('3/14/2024 18:00', 45365.75, 'm/d/yyyy h:mm:ss');
  reads('true', true);
  reads('2.5 m', '2.5 m');
  reads("'007", '007');
  reads(' run 1 ', ' run 1 ');
  assert.deepEqual(parseInput('=A1'), { f: '=A1' });
  assert.deepEqual(parseInput('+A1*2'), { f: '=+A1*2' });
  assert.equal(parseInput(''), null);
  assert.equal(parseNumberText('12 apples'), null);
  for (const text of ['12.5', '5%', '3/14/2024', "'007", 'TRUE', '=A1+1', 'hello', "'=x", '-0.000001', '$5.00', "'TRUE"]) {
    const cell = cellFromInput(text)!;
    assert.deepEqual(cellFromInput(editText(cell), cell), cell, `${text} survives being edited`);
  }
  assert.equal(editText({ v: 0.123456, style: { numberFormat: '0%' } }), '12.3456%', 'editing shows every digit');
  assert.equal(editText({ v: 1.23456, style: { numberFormat: '0.00' } }), '1.23456');
  assert.equal(cellFromInput('5', { v: 1, style: { numberFormat: '0%' } })!.v, 0.05);

  // --- Number formats ---
  for (const [value, pattern, text] of [
    [1234.5678, '#,##0.00', '1,234.57'], [1234567, '#,##0', '1,234,567'], [0.5, '#.##', '.5'], [5, '0.##', '5.'],
    [-1234.5, '#,##0.00', '-1,234.50'], [-3, '0;(0)', '(3)'], [0, '0;-0;"zero"', 'zero'], [-0.001, '0.00', '0.00'],
    [0.000123, '0.00E+00', '1.23E-04'], [9.999, '0.00E+00', '1.00E+01'], [12345, '##0.0E+0', '12.3E+3'], [0, '0.00E+00', '0.00E+00'],
    [0.1234, '0.0%', '12.3%'], [0.07, '0%', '7%'], [1234567, '0.0,,"M"', '1.2M'], [5, '000', '005'], [2.5, '0.0" m/s"', '2.5 m/s'],
    [1.005, '0.00', '1.01'], [1e21, '0', '1000000000000000000000'],
    [45365.75, 'm/d/yyyy h:mm', '3/14/2024 18:00'], [45365.75, 'dddd, mmmm d', 'Thursday, March 14'], [45365.75, 'h:mm am/pm', '6:00 PM'],
    [45365.5 + 7 / 1440, 'hh:mm:ss', '12:07:00'], [1.5, '[h]:mm', '36:00'], [12.3456 / 86400, 's.00', '12.35'], [45365, 'yy-mm-dd', '24-03-14'],
  ] as const) assert.equal(formatNumber(value, pattern), text, `${value} as ${pattern}`);
  assert.equal(formatTextValue('x', '0;0;0;"<"@">"'), '<x>');
  for (const [value, text] of [
    [1 / 3, '0.3333333333'], [0.1 + 0.2, '0.3'], [100, '100'], [1e14, '100000000000000'], [1e15, '1.00E+15'], [1234.5, '1234.5'],
    [-0.05, '-0.05'], [123456789.123456, '123456789.1'], [0.00001234, '0.00001234'], [2 ** 0.5, '1.414213562'],
  ] as const) assert.equal(formatGeneral(value), text);
};
