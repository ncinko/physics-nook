/** How a cell's value is shown. */
import { cellKey } from './address.ts';
import { isDatePattern, formatGeneral, formatNumber, formatTextValue } from './numberFormat.ts';
import { functions } from './functions/index.ts';
import { FormulaSyntaxError, parseFormula } from './parser.ts';
import type { AstNode } from './parser.ts';
import { refRange } from './rewrite.ts';
import { isError } from './values.ts';
import type { Scalar } from './values.ts';
import type { Sheet, Workbook } from './workbook.ts';

export const displayText = (value: Scalar, format?: string): string => {
  if (value === null) return '';
  if (isError(value)) return value.code;
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string') return format ? formatTextValue(value, format) : value;
  return format ? formatNumber(value, format) : formatGeneral(value);
};

/** Numbers sit at the right, TRUE, FALSE and errors in the middle, text at the left. */
export const defaultAlign = (value: Scalar): 'left' | 'center' | 'right' =>
  typeof value === 'number' ? 'right' : typeof value === 'boolean' || isError(value) ? 'center' : 'left';

const RETURNS = { date: 'm/d/yyyy', datetime: 'm/d/yyyy h:mm:ss', time: 'h:mm am/pm' } as const;
/** Functions whose result is one of the values they were given, so it keeps their format. */
const KEEPS_FORMAT = new Set([
  'SUM', 'AVERAGE', 'MIN', 'MAX', 'MEDIAN', 'MODE', 'LARGE', 'SMALL', 'ROUND', 'ABS', 'INDEX', 'IF', 'IFERROR', 'SORT', 'FILTER', 'UNIQUE', 'ARRAYFORMULA',
]);

/**
 * The format a new formula picks up when its cell has none: a date plus 1 is
 * still a date, and the sum of some dollar amounts is in dollars.
 */
export const inferFormat = (workbook: Workbook, home: Sheet, formula: string): string | undefined => {
  const visit = (node: AstNode): string | undefined => {
    switch (node.type) {
      case 'ref': {
        const sheet = node.sheet === undefined ? home : workbook.sheets.find((s) => s.name.toLowerCase() === node.sheet!.toLowerCase());
        const { r1, c1, r2 } = refRange(node);
        for (let row = r1; row <= Math.min(r2, r1 + 2); row += 1) {
          const cell = sheet?.cells.get(cellKey(row, c1));
          if (cell?.style?.numberFormat) return cell.style.numberFormat;
        }
        return undefined;
      }
      case 'unary':
        return node.op === '%' ? undefined : visit(node.arg);
      case 'binary': {
        if (node.op !== '+' && node.op !== '-') return undefined;
        const left = visit(node.left);
        const right = visit(node.right);
        // The gap between two dates is a number of days.
        if (node.op === '-' && left && right && isDatePattern(left) && isDatePattern(right)) return undefined;
        return left ?? right;
      }
      case 'call': {
        const returns = functions.get(node.name)?.returns;
        if (returns) return RETURNS[returns];
        if (!KEEPS_FORMAT.has(node.name)) return undefined;
        return node.name === 'IF' ? (node.args[1] && visit(node.args[1])) : node.args[0] && visit(node.args[0]);
      }
      default:
        return undefined;
    }
  };
  try {
    return visit(parseFormula(formula).ast);
  } catch (error) {
    if (error instanceof FormulaSyntaxError) return undefined;
    throw error;
  }
};
