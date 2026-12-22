/**
 * Works out one formula in the terminal, against a small pendulum data set:
 * lengths (m) in A2:A6 and periods (s) in B2:B6.
 *
 *   node --experimental-strip-types tests/sheets/try.ts '=SLOPE(B2:B6,A2:A6)'
 */
import { explainError, isArray, isError, toRows } from '../../src/lib/sheets/values.ts';
import type { Scalar } from '../../src/lib/sheets/values.ts';
import { engineOf } from './helpers.ts';

const DATA = { A1: 'L (m)', B1: 'T (s)', A2: 0.2, B2: 0.9, A3: 0.4, B3: 1.27, A4: 0.6, B4: 1.55, A5: 0.8, B5: 1.8, A6: 1, B6: 2.01 };
const show = (value: Scalar): string => {
  if (!isError(value)) return value === null ? '(empty)' : String(value);
  const { cause, advice } = explainError(value);
  return `${value.code}  ${cause} ${advice}`;
};

const formula = process.argv[2] ?? '=LINEST(B2:B6,A2:A6,TRUE,TRUE)';
const result = engineOf(DATA).evaluateFormula(formula.startsWith('=') ? formula : `=${formula}`, 's1', 9, 7);
console.log(formula);
console.log(isArray(result) ? toRows(result).map((row) => row.map(show).join('\t')).join('\n') : show(result));
