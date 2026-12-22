/** Input rules: which values a cell accepts, and the choices of a drop-down. */
import { cellKey } from './address.ts';
import { conditionValue, describeCondition, meets } from './conditions.ts';
import { displayText } from './display.ts';
import type { Engine } from './engine.ts';
import { FormulaSyntaxError, parseFormula } from './parser.ts';
import { refRange } from './rewrite.ts';
import { isArray } from './values.ts';
import type { Scalar } from './values.ts';
import { findSheet } from './workbook.ts';
import type { InputRule } from './workbook.ts';

/** A reference written so that it stays put when its rule covers many cells: "D1:D5" gives "$D$1:$D$5". null when it is not one. */
export const fixedRange = (text: string): string | null => {
  try {
    const { ast } = parseFormula(`=${text}`);
    if (ast.type !== 'ref') return null;
    return text.slice(0, text.lastIndexOf('!') + 1) + text.slice(text.lastIndexOf('!') + 1).toUpperCase().replace(/\$/g, '').replace(/[A-Z]+|\d+/g, '$$$&');
  } catch (error) {
    if (error instanceof FormulaSyntaxError) return null;
    throw error;
  }
};

const MAX_CHOICES = 500;

export const choicesOf = (engine: Engine, sheetId: string, rule: InputRule): string[] => {
  if (rule.type === 'list') return rule.options;
  if (rule.type !== 'range') return [];
  try {
    const { ast } = parseFormula(rule.source);
    if (ast.type !== 'ref') return [];
    const home = findSheet(engine.workbook, sheetId);
    const sheet = ast.sheet === undefined ? home : engine.workbook.sheets.find((s) => s.name.toLowerCase() === ast.sheet!.toLowerCase());
    if (!sheet) return [];
    const found = new Set<string>();
    engine.eachValue(sheet.id, refRange(ast), (value, row, col) => {
      if (found.size < MAX_CHOICES) found.add(displayText(value, sheet.cells.get(cellKey(row, col))?.style?.numberFormat));
    });
    return [...found];
  } catch (error) {
    if (error instanceof FormulaSyntaxError) return [];
    throw error;
  }
};

/** Why a value is not allowed, or null when it is. An empty cell is always allowed. */
export const inputProblem = (engine: Engine, sheetId: string, row: number, col: number, rule: InputRule, value: Scalar, format?: string): string | null => {
  if (value === null || value === '') return null;
  const shown = displayText(value, format);
  let expected: string;
  if (rule.type === 'checkbox') {
    if (typeof value === 'boolean') return null;
    expected = 'This cell takes only TRUE or FALSE.';
  } else if (rule.type === 'condition') {
    const read = (text: string): Scalar => {
      if (!text.startsWith('=')) return conditionValue(text);
      const result = engine.evaluateFormula(text, sheetId, row, col);
      return isArray(result) ? result.data[0] : result;
    };
    if (meets(rule.condition, value, shown, read)) return null;
    expected = `The value here must meet this rule: ${describeCondition(rule.condition).toLowerCase()}.`;
  } else {
    const plain = displayText(value);
    if (choicesOf(engine, sheetId, rule).some((choice) => choice.toLowerCase() === shown.toLowerCase() || choice === plain)) return null;
    expected = 'Choose one of the values in the list.';
  }
  return rule.help || expected;
};
