import { MAX_RESULT_CELLS, toArray } from '../evaluate.ts';
import { roundTo, sum } from '../numeric.ts';
import { array, checkNumber, errors, isError, isRef } from '../values.ts';
import type { ArrayValue, Scalar, Value } from '../values.ts';
import { criterion, matchingPositions, numbers } from './helpers.ts';
import { category } from './registry.ts';
import type { Ctx } from './registry.ts';
import { aggregate } from './statistics.ts';

const fn = category('Math');

const LIST = 'value1 a A number or range | value2?* a More numbers or ranges';

fn('SUM', LIST, 'Adds numbers. Text and empty cells in a range are ignored.', 'SUM(B2:B11)', (ctx, ...args: Value[]) =>
  checkNumber(sum(numbers(ctx, args))));
fn('PRODUCT', LIST, 'Multiplies numbers together.', 'PRODUCT(2, 3, 4)', (ctx, ...args: Value[]) => {
  const values = numbers(ctx, args);
  return values.length ? checkNumber(values.reduce((a, b) => a * b, 1)) : 0;
});
fn('SUMSQ', LIST, 'Adds the squares of numbers.', 'SUMSQ(3, 4)', (ctx, ...args: Value[]) =>
  checkNumber(sum(numbers(ctx, args).map((x) => x * x))));

const one = (
  name: string,
  what: string,
  description: string,
  example: string,
  calculate: (x: number) => number,
): void => fn(name, `value n ${what}`, description, example, (_ctx, x: number) => checkNumber(calculate(x)));

one('ABS', 'The number', 'Absolute value: the size of a number without its sign.', 'ABS(-9.8)', Math.abs);
one('SQRT', 'A number that is not negative', 'Positive square root.', 'SQRT(B2/9.8)', (x) => {
  if (x < 0) throw errors.num(`SQRT needs a number that is not negative, but this is ${x}.`);
  return Math.sqrt(x);
});
one('EXP', 'The power', 'e raised to a power.', 'EXP(-A2/2.2)', Math.exp);
const logarithm = (name: string, x: number): void => {
  if (x <= 0) throw errors.num(`${name} needs a number greater than 0, but this is ${x}.`);
};
one('LN', 'A number greater than 0', 'Natural logarithm (base e).', 'LN(B2)', (x) => {
  logarithm('LN', x);
  return Math.log(x);
});
one('LOG10', 'A number greater than 0', 'Logarithm to base 10.', 'LOG10(1000)', (x) => {
  logarithm('LOG10', x);
  return Math.log10(x);
});
fn('LOG', 'value n A number greater than 0 | base? n The base; 10 if left out',
  'Logarithm to a base you choose. LOG is base 10 unless you say otherwise; use LN for the natural logarithm.', 'LOG(8, 2)',
  (_ctx, x: number, base = 10) => {
    logarithm('LOG', x);
    logarithm('LOG', base);
    if (base === 1) throw errors.div0('A logarithm cannot have base 1.');
    if (base === 10) return Math.log10(x);
    if (base === 2) return Math.log2(x);
    return Math.log(x) / Math.log(base);
  });
fn('PI', '', 'The number π.', '2*PI()*SQRT(B2/9.8)', () => Math.PI);
fn('POWER', 'base n The number | exponent n The power', 'A number raised to a power, the same as base^exponent.', 'POWER(B2, 2)',
  (_ctx, base: number, exponent: number) => {
    if (base === 0 && exponent < 0) throw errors.div0('Zero to a negative power divides by zero.');
    return checkNumber(base ** exponent);
  });

const ANGLE = 'An angle in radians';
one('SIN', ANGLE, 'Sine of an angle in radians.', 'SIN(RADIANS(30))', Math.sin);
one('COS', ANGLE, 'Cosine of an angle in radians.', 'COS(RADIANS(60))', Math.cos);
one('TAN', ANGLE, 'Tangent of an angle in radians.', 'TAN(RADIANS(45))', Math.tan);
one('ASIN', 'A number from -1 to 1', 'Inverse sine, in radians.', 'DEGREES(ASIN(0.5))', Math.asin);
one('ACOS', 'A number from -1 to 1', 'Inverse cosine, in radians.', 'DEGREES(ACOS(0.5))', Math.acos);
one('ATAN', 'A number', 'Inverse tangent, in radians.', 'DEGREES(ATAN(1))', Math.atan);
fn('ATAN2', 'x n The x coordinate | y n The y coordinate',
  'Angle from the x axis to the point (x, y), in radians. Note that x comes first.', 'DEGREES(ATAN2(3, 4))',
  (_ctx, x: number, y: number) => {
    if (x === 0 && y === 0) throw errors.div0('The point (0, 0) has no angle.');
    return Math.atan2(y, x);
  });
one('SINH', 'A number', 'Hyperbolic sine.', 'SINH(1)', Math.sinh);
one('COSH', 'A number', 'Hyperbolic cosine.', 'COSH(1)', Math.cosh);
one('TANH', 'A number', 'Hyperbolic tangent.', 'TANH(1)', Math.tanh);
one('RADIANS', 'An angle in degrees', 'Converts degrees to radians.', 'RADIANS(180)', (x) => (x * Math.PI) / 180);
one('DEGREES', 'An angle in radians', 'Converts radians to degrees.', 'DEGREES(PI())', (x) => (x * 180) / Math.PI);

const PLACES = 'value n The number to round | places? n Decimal places to keep; 0 if left out, negative for tens or hundreds';
fn('ROUND', PLACES, 'Rounds to a number of decimal places. This changes the value; a number format only changes what is shown.', 'ROUND(9.8067, 2)',
  (_ctx, x: number, places = 0) => roundTo(x, places));
fn('ROUNDUP', PLACES, 'Rounds away from zero.', 'ROUNDUP(2.301, 1)', (_ctx, x: number, places = 0) => roundTo(x, places, 'up'));
fn('ROUNDDOWN', PLACES, 'Rounds toward zero.', 'ROUNDDOWN(2.389, 1)', (_ctx, x: number, places = 0) => roundTo(x, places, 'down'));
fn('TRUNC', PLACES, 'Cuts off digits without rounding.', 'TRUNC(-2.7)', (_ctx, x: number, places = 0) => roundTo(x, places, 'down'));

/** value / factor, with rounding dust removed so 0.3/0.1 is exactly 3. */
const ratio = (value: number, factor: number): number => Number((value / factor).toPrecision(15));
const multiple = (count: number, factor: number): number => Number((count * factor).toPrecision(15));

fn('MROUND', 'value n The number to round | factor n Round to a multiple of this', 'Rounds to the nearest multiple of a number.', 'MROUND(7.3, 0.5)',
  (_ctx, value: number, factor: number) => {
    if (value === 0 || factor === 0) return 0;
    if (value * factor < 0) throw errors.num('The number and the factor must have the same sign.');
    return multiple(roundTo(ratio(value, factor), 0), factor);
  });
const FACTOR = 'value n The number to round | factor? n Round to a multiple of this; 1 if left out';
fn('CEILING', FACTOR, 'Rounds up to a multiple of a number.', 'CEILING(7.2, 0.5)', (_ctx, value: number, factor = 1) => {
  if (value === 0 || factor === 0) return 0;
  if (value > 0 && factor < 0) throw errors.num('A positive number needs a positive factor.');
  return checkNumber(multiple(Math.ceil(ratio(value, factor)), factor));
});
fn('FLOOR', FACTOR, 'Rounds down to a multiple of a number.', 'FLOOR(7.8, 0.5)', (_ctx, value: number, factor = 1) => {
  if (value === 0) return 0;
  if (factor === 0) throw errors.div0('The factor cannot be 0.');
  if (value > 0 && factor < 0) throw errors.num('A positive number needs a positive factor.');
  return checkNumber(multiple(Math.floor(ratio(value, factor)), factor));
});
one('INT', 'The number', 'Rounds down to a whole number, so INT(-2.5) is -3.', 'INT(7.9)', Math.floor);
one('SIGN', 'The number', '1 for a positive number, -1 for a negative one, 0 for zero.', 'SIGN(-3)', Math.sign);
fn('MOD', 'dividend n The number to divide | divisor n What to divide by', 'Remainder after division. It has the sign of the divisor.', 'MOD(17, 5)',
  (_ctx, a: number, b: number) => {
    if (b === 0) throw errors.div0();
    const remainder = a % b;
    return checkNumber(remainder !== 0 && remainder < 0 !== b < 0 ? remainder + b : remainder);
  });

/** Like Excel and Sheets, the summed range starts at its first cell and takes the shape of the tested one. */
export const sameShape = (ctx: Ctx, tested: ArrayValue, value: Value): ArrayValue => {
  if (!isRef(value)) return toArray(ctx, value);
  const size = ctx.host.sheetSize(value.sheetId);
  const r2 = value.r1 + tested.rows - 1;
  const c2 = value.c1 + tested.cols - 1;
  if (r2 >= size.rows || c2 >= size.cols) throw errors.ref('The range to add up runs past the edge of the sheet.');
  return ctx.host.readArray({ ...value, r2, c2 });
};

export const pickNumbers = (values: ArrayValue, positions: readonly number[]): number[] =>
  positions.flatMap((i) => {
    const value = values.data[i];
    if (isError(value)) throw value;
    return typeof value === 'number' ? [value] : [];
  });

export const conditional = (ctx: Ctx, range: Value, condition: Scalar, target?: Value): number[] => {
  const tested = toArray(ctx, range);
  const test = criterion(condition);
  const values = target === undefined ? tested : sameShape(ctx, tested, target);
  return pickNumbers(values, tested.data.flatMap((value, i) => (test(value) ? [i] : [])));
};

fn('SUMIF', 'range a Cells to test | criterion s The condition, such as ">2" or "red" | sum_range? a Cells to add; the tested cells if left out',
  'Adds the cells that meet a condition.', 'SUMIF(A2:A20, ">2", B2:B20)',
  (ctx, range: Value, condition: Scalar, target?: Value) => checkNumber(sum(conditional(ctx, range, condition, target))));
fn('SUMIFS',
  'sum_range a Cells to add | criteria_range1 a Cells to test | criterion1 s The condition | criteria_range2?* a More cells to test | criterion2?* s Their condition',
  'Adds the cells that meet every condition.', 'SUMIFS(C2:C20, A2:A20, ">2", B2:B20, "run 1")',
  (ctx, target: Value, ...pairs: Value[]) => {
    const values = toArray(ctx, target);
    return checkNumber(sum(pickNumbers(values, matchingPositions(ctx, pairs, values))));
  });
fn('SUMPRODUCT', 'array1 a A range or array | array2?* a More, all the same size', 'Multiplies matching cells together, then adds the products.', 'SUMPRODUCT(A2:A11, B2:B11)',
  (ctx, ...args: Value[]) => {
    const arrays = args.map((arg) => toArray(ctx, arg));
    if (arrays.some((a) => a.rows !== arrays[0].rows || a.cols !== arrays[0].cols)) {
      throw errors.value('Every range in SUMPRODUCT must be the same size.');
    }
    return checkNumber(sum(arrays[0].data.map((_, i) =>
      arrays.reduce((product, a) => {
        const value = a.data[i];
        if (isError(value)) throw value;
        return typeof value === 'number' ? product * value : typeof value === 'boolean' && arrays.length === 1 ? Number(value) : 0;
      }, 1))));
  }, { arrayArgs: true });

const SUBTOTALS = ['AVERAGE', 'COUNT', 'COUNTA', 'MAX', 'MIN', 'PRODUCT', 'STDEV', 'STDEVP', 'SUM', 'VAR', 'VARP'];
fn('SUBTOTAL', 'function_code n 1 average, 2 count, 3 counta, 4 max, 5 min, 6 product, 7 stdev, 8 stdevp, 9 sum, 10 var, 11 varp. Add 100 to skip rows you hid yourself | range1 r Cells to use | range2?* r More cells',
  'Sum, average and so on that skips rows hidden by a filter, and skips other SUBTOTALs.', 'SUBTOTAL(9, B2:B20)',
  (ctx, code: number, ...ranges: Value[]) => {
    const name = SUBTOTALS[(code > 100 ? code - 100 : code) - 1];
    if (!name) throw errors.value('The code must be 1 to 11, or 101 to 111.');
    const values: Scalar[] = [];
    for (const range of ranges) {
      if (!isRef(range)) continue;
      ctx.host.eachCell(range, (value, row, col) => {
        if (ctx.host.isRowHidden(range.sheetId, row, code < 100)) return;
        if (/\bSUBTOTAL\s*\(/i.test(ctx.host.formulaAt(range.sheetId, row, col) ?? '')) return;
        values.push(value);
      });
    }
    return aggregate(name, ctx, array(values.length, 1, values));
  });

fn('RAND', '', 'A new random number from 0 up to 1 every time the sheet changes.', 'RAND()', (ctx) => ctx.host.random(), { volatile: true });
fn('RANDBETWEEN', 'low n Smallest whole number | high n Largest whole number', 'A new random whole number every time the sheet changes.', 'RANDBETWEEN(1, 6)',
  (ctx, low: number, high: number) => {
    const from = Math.ceil(low);
    const to = Math.floor(high);
    if (to < from) throw errors.num('The low number must not be larger than the high number.');
    return from + Math.floor(ctx.host.random() * (to - from + 1));
  }, { volatile: true });
fn('SEQUENCE', 'rows n How many rows | columns? n How many columns; 1 if left out | start? n First number; 1 if left out | step? n Added each time; 1 if left out',
  'A list or grid of evenly spaced numbers.', 'SEQUENCE(11, 1, 0, 0.1)',
  (_ctx, rows: number, cols = 1, start = 1, step = 1) => {
    const r = Math.trunc(rows);
    const c = Math.trunc(cols);
    if (r < 1 || c < 1) throw errors.num('SEQUENCE needs at least one row and one column.');
    if (r * c > MAX_RESULT_CELLS) throw errors.value('This result has too many cells.');
    // Multiplying, then rounding to 15 digits, keeps 0.1 steps from drifting.
    return array(r, c, Array.from({ length: r * c }, (_, i) => Number((start + i * step).toPrecision(15))));
  });

