import { toArray } from '../evaluate.ts';
import {
  leastSquares,
  mean,
  normalCdf,
  normalInverse,
  normalPdf,
  sum,
  sumSquaredDeviations,
  tInverseTwoTailed,
} from '../numeric.ts';
import type { LeastSquares } from '../numeric.ts';
import { array, checkNumber, errors, fromRows, identityKey, isArray, isError, isRef } from '../values.ts';
import type { ArrayValue, Scalar, Value } from '../values.ts';
import { allValues, criterion, matchingPositions, numberPairs, numbers, requireSome } from './helpers.ts';
import { conditional, pickNumbers } from './math.ts';
import { category, functions } from './registry.ts';
import type { Ctx } from './registry.ts';

const fn = category('Statistics');

/** Runs a one-range function by name, for SUBTOTAL. */
export const aggregate = (name: string, ctx: Ctx, values: ArrayValue): Value => functions.get(name)!.run(ctx, values);

const LIST = 'value1 a A number or range | value2?* a More numbers or ranges';

/** Defines a function of all the numbers in its arguments. */
const list = (names: string, description: string, example: string, calculate: (values: number[]) => number): void =>
  fn(names, LIST, description, example, (ctx, ...args: Value[]) => checkNumber(calculate(numbers(ctx, args))));

const maximum = (values: readonly number[]): number => values.reduce((a, b) => Math.max(a, b), -Infinity);
const minimum = (values: readonly number[]): number => values.reduce((a, b) => Math.min(a, b), Infinity);
const ascending = (values: readonly number[]): number[] => [...values].sort((a, b) => a - b);

list('AVERAGE', 'The mean of the numbers. Text and empty cells in a range are ignored.', 'AVERAGE(B2:B6)', (values) => mean(requireSome(values)));
list('MAX', 'The largest number.', 'MAX(B2:B11)', (values) => (values.length ? maximum(values) : 0));
list('MIN', 'The smallest number.', 'MIN(B2:B11)', (values) => (values.length ? minimum(values) : 0));

const quantile = (values: readonly number[], p: number): number => {
  const sorted = ascending(values);
  const position = p * (sorted.length - 1);
  const low = Math.floor(position);
  const fraction = position - low;
  return fraction === 0 ? sorted[low] : sorted[low] + fraction * (sorted[low + 1] - sorted[low]);
};
const someNumbers = (values: number[]): number[] => {
  if (!values.length) throw errors.num('There are no numbers in this range.');
  return values;
};
list('MEDIAN', 'The middle value.', 'MEDIAN(B2:B11)', (values) => quantile(someNumbers(values), 0.5));
list('MODE', 'The most common number.', 'MODE(B2:B11)', (values) => {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = NaN;
  let most = 1;
  for (const [value, count] of counts) {
    if (count > most) {
      best = value;
      most = count;
    }
  }
  if (most === 1) throw errors.na('No number appears more than once.');
  return best;
});

const sampleVariance = (values: number[]): number => {
  if (values.length < 2) throw errors.div0('A sample standard deviation needs at least two numbers.');
  return sumSquaredDeviations(values) / (values.length - 1);
};
const populationVariance = (values: number[]): number => sumSquaredDeviations(requireSome(values)) / values.length;
list('STDEV STDEV.S', 'Sample standard deviation: the spread of repeated measurements. Divides by n - 1.', 'STDEV(B2:B6)', (values) => Math.sqrt(sampleVariance(values)));
list('STDEV.P STDEVP', 'Population standard deviation. Divides by n. For repeated measurements use STDEV.', 'STDEV.P(B2:B6)', (values) => Math.sqrt(populationVariance(values)));
list('VAR VAR.S', 'Sample variance, the square of STDEV.', 'VAR(B2:B6)', sampleVariance);
list('VAR.P VARP', 'Population variance, the square of STDEV.P.', 'VAR.P(B2:B6)', populationVariance);

fn('COUNT', 'value1 A A value or range | value2?* A More values or ranges', 'How many cells hold numbers.', 'COUNT(B2:B11)', (ctx, ...args: Value[]) => {
  let count = 0;
  for (const arg of args) {
    if (isRef(arg)) ctx.host.eachCell(arg, (value) => { if (typeof value === 'number') count += 1; });
    else if (isArray(arg)) count += arg.data.filter((value) => typeof value === 'number').length;
    else if (typeof arg === 'number' || typeof arg === 'boolean') count += 1;
    else if (typeof arg === 'string' && criterionNumber(arg)) count += 1;
  }
  return count;
});
const criterionNumber = (text: string): boolean => /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?%?\s*$/i.test(text);
fn('COUNTA', 'value1 A A value or range | value2?* A More values or ranges', 'How many cells are not empty.', 'COUNTA(A2:A11)', (ctx, ...args: Value[]) => {
  let count = 0;
  for (const arg of args) {
    if (isRef(arg)) ctx.host.eachCell(arg, () => { count += 1; });
    else if (isArray(arg)) count += arg.data.filter((value) => value !== null).length;
    else count += 1;
  }
  return count;
});
fn('COUNTBLANK', 'range A Cells to look at | range2?* A More cells', 'How many cells are empty, or show empty text.', 'COUNTBLANK(B2:B11)', (ctx, ...args: Value[]) =>
  allValues(ctx, args).filter((value) => value === null || value === '').length);
fn('COUNTUNIQUE', 'value1 a A value or range | value2?* a More values or ranges', 'How many different values there are.', 'COUNTUNIQUE(A2:A20)', (ctx, ...args: Value[]) =>
  new Set(allValues(ctx, args).filter((value) => value !== null && value !== '').map(identityKey)).size);
fn('COUNTIF', 'range A Cells to test | criterion v The condition, such as ">2" or "red"', 'How many cells meet a condition.', 'COUNTIF(B2:B20, ">2")', (ctx, range: Value, condition: Scalar) =>
  toArray(ctx, range).data.filter(criterion(condition)).length);
fn('COUNTIFS', 'criteria_range1 A Cells to test | criterion1 v The condition | criteria_range2?* A More cells to test | criterion2?* v Their condition',
  'How many rows meet every condition.', 'COUNTIFS(A2:A20, ">2", B2:B20, "<5")', (ctx, ...pairs: Value[]) => matchingPositions(ctx, pairs).length);

fn('AVERAGEIF', 'criteria_range a Cells to test | criterion s The condition, such as ">2" or "red" | average_range? a Cells to average; the tested cells if left out',
  'The mean of the cells that meet a condition.', 'AVERAGEIF(A2:A20, "run 1", B2:B20)', (ctx, range: Value, condition: Scalar, target?: Value) => {
    const values = conditional(ctx, range, condition, target);
    if (!values.length) throw errors.div0('No numbers meet this condition.');
    return checkNumber(mean(values));
  });
const IFS = (first: string): string =>
  `${first} | criteria_range1 a Cells to test | criterion1 s The condition | criteria_range2?* a More cells to test | criterion2?* s Their condition`;
const chosen = (ctx: Ctx, target: Value, pairs: Value[]): number[] => {
  const values = toArray(ctx, target);
  return pickNumbers(values, matchingPositions(ctx, pairs, values));
};
fn('AVERAGEIFS', IFS('average_range a Cells to average'), 'The mean of the cells that meet every condition.', 'AVERAGEIFS(C2:C20, A2:A20, ">2", B2:B20, "run 1")',
  (ctx, target: Value, ...pairs: Value[]) => {
    const values = chosen(ctx, target, pairs);
    if (!values.length) throw errors.div0('No numbers meet these conditions.');
    return checkNumber(mean(values));
  });
fn('MINIFS', IFS('range a Cells to search'), 'The smallest number that meets every condition.', 'MINIFS(C2:C20, A2:A20, ">2")',
  (ctx, target: Value, ...pairs: Value[]) => {
    const values = chosen(ctx, target, pairs);
    return values.length ? minimum(values) : 0;
  });
fn('MAXIFS', IFS('range a Cells to search'), 'The largest number that meets every condition.', 'MAXIFS(C2:C20, A2:A20, ">2")',
  (ctx, target: Value, ...pairs: Value[]) => {
    const values = chosen(ctx, target, pairs);
    return values.length ? maximum(values) : 0;
  });

const ranked = (ctx: Ctx, data: Value, n: number): [number[], number] => {
  const values = ascending(numbers(ctx, [data]));
  const index = Math.trunc(n);
  if (index < 1 || index > values.length) throw errors.num(`There are ${values.length} numbers, so position ${index} does not exist.`);
  return [values, index];
};
fn('LARGE', 'data a The numbers | n n 1 for the largest, 2 for the next', 'The nth largest number.', 'LARGE(B2:B11, 2)', (ctx, data: Value, n: number) => {
  const [values, index] = ranked(ctx, data, n);
  return values[values.length - index];
});
fn('SMALL', 'data a The numbers | n n 1 for the smallest, 2 for the next', 'The nth smallest number.', 'SMALL(B2:B11, 2)', (ctx, data: Value, n: number) => {
  const [values, index] = ranked(ctx, data, n);
  return values[index - 1];
});
fn('RANK', 'value n The number to place | data a All the numbers | is_ascending? b TRUE to give the smallest rank 1', 'The place of a number in a list. The largest is 1 unless you say otherwise.', 'RANK(B2, B2:B11)',
  (ctx, value: number, data: Value, isAscending = false) => {
    const values = numbers(ctx, [data]);
    if (!values.includes(value)) throw errors.na(`${value} is not in the list.`);
    return 1 + values.filter((other) => (isAscending ? other < value : other > value)).length;
  });
fn('PERCENTILE', 'data a The numbers | percentile n From 0 to 1', 'The value below which a given fraction of the numbers lie.', 'PERCENTILE(B2:B11, 0.9)', (ctx, data: Value, p: number) => {
  if (p < 0 || p > 1) throw errors.num('The percentile must be from 0 to 1.');
  return quantile(someNumbers(numbers(ctx, [data])), p);
});
fn('QUARTILE', 'data a The numbers | quartile_number n 0 minimum, 1 first quartile, 2 median, 3 third quartile, 4 maximum', 'The value at a quarter, half or three quarters of the way through the sorted numbers.', 'QUARTILE(B2:B11, 1)',
  (ctx, data: Value, quarter: number) => {
    const q = Math.trunc(quarter);
    if (q < 0 || q > 4) throw errors.num('The quartile number must be from 0 to 4.');
    return quantile(someNumbers(numbers(ctx, [data])), q / 4);
  });

// --- Two-variable statistics ------------------------------------------------

const moments = (ctx: Ctx, yArg: Value, xArg: Value) => {
  const { x, y } = numberPairs(ctx, yArg, xArg);
  const xMean = mean(x);
  const yMean = mean(y);
  return {
    n: x.length,
    xMean,
    yMean,
    sxx: sumSquaredDeviations(x),
    syy: sumSquaredDeviations(y),
    sxy: sum(x.map((value, i) => (value - xMean) * (y[i] - yMean))),
  };
};
const XY = 'data_y a The y values (listed first) | data_x a The x values';
const NO_SPREAD = 'All the x values are the same, so there is no line to fit.';
const slopeOf = (m: ReturnType<typeof moments>): number => {
  if (m.sxx === 0) throw errors.div0(NO_SPREAD);
  return m.sxy / m.sxx;
};
fn('SLOPE', XY, 'Slope of the best straight line. The y values come first.', 'SLOPE(B2:B11, A2:A11)', (ctx, y: Value, x: Value) => checkNumber(slopeOf(moments(ctx, y, x))));
fn('INTERCEPT', XY, 'Where the best straight line crosses the y axis. The y values come first.', 'INTERCEPT(B2:B11, A2:A11)', (ctx, y: Value, x: Value) => {
  const m = moments(ctx, y, x);
  return checkNumber(m.yMean - slopeOf(m) * m.xMean);
});
const correlation = (ctx: Ctx, y: Value, x: Value): number => {
  const m = moments(ctx, y, x);
  if (m.sxx === 0 || m.syy === 0) throw errors.div0('One of the ranges has no variation.');
  return Math.max(-1, Math.min(1, m.sxy / Math.sqrt(m.sxx * m.syy)));
};
fn('CORREL', XY, 'Correlation coefficient r, from -1 to 1.', 'CORREL(B2:B11, A2:A11)', correlation);
fn('RSQ', XY, 'R², the fraction of the variation in y that a straight line accounts for.', 'RSQ(B2:B11, A2:A11)', (ctx, y: Value, x: Value) => correlation(ctx, y, x) ** 2);
fn('STEYX', XY, 'Typical distance of the points from the best straight line, in the units of y.', 'STEYX(B2:B11, A2:A11)', (ctx, y: Value, x: Value) => {
  const m = moments(ctx, y, x);
  if (m.n < 3) throw errors.div0('This needs at least three points.');
  return Math.sqrt(Math.max(0, m.syy - slopeOf(m) * m.sxy) / (m.n - 2));
});
fn('FORECAST', `x n The x value to predict at | ${XY}`, 'The y value of the best straight line at a given x.', 'FORECAST(1.5, B2:B11, A2:A11)', (ctx, at: number, y: Value, x: Value) => {
  const m = moments(ctx, y, x);
  return checkNumber(m.yMean + slopeOf(m) * (at - m.xMean));
});

interface FitData {
  y: number[];
  /** One array per x variable. */
  columns: number[][];
  /** The y values run down a column, so each x variable is a column. */
  vertical: boolean;
}

const fitNumbers = (name: string, value: ArrayValue): number[] =>
  value.data.map((cell) => {
    if (isError(cell)) throw cell;
    if (typeof cell === 'number') return cell;
    throw errors.value(`${name} needs a number in every cell of its ranges, but found ${cell === null ? 'an empty cell' : `"${cell}"`}.`);
  });

const split = (values: number[], cols: number, vertical: boolean): number[][] => {
  const rows = values.length / cols;
  return vertical
    ? Array.from({ length: cols }, (_, c) => Array.from({ length: rows }, (_, r) => values[r * cols + c]))
    : Array.from({ length: rows }, (_, r) => values.slice(r * cols, (r + 1) * cols));
};

const readFit = (ctx: Ctx, name: string, yArg: Value, xArg?: Value): FitData => {
  const ys = toArray(ctx, yArg);
  const y = fitNumbers(name, ys);
  if (xArg === undefined) return { y, columns: [y.map((_, i) => i + 1)], vertical: ys.cols === 1 };
  const xs = toArray(ctx, xArg);
  const x = fitNumbers(name, xs);
  if (ys.cols === 1 && xs.rows === ys.rows) return { y, columns: split(x, xs.cols, true), vertical: true };
  if (ys.rows === 1 && xs.cols === ys.cols) return { y, columns: split(x, xs.cols, false), vertical: false };
  if (ys.rows === xs.rows && ys.cols === xs.cols) return { y, columns: [x], vertical: true };
  throw errors.ref(`The y range has ${y.length} cells but the x range has ${x.length}. They must match.`);
};

const logs = (name: string, y: number[]): number[] =>
  y.map((value) => {
    if (value <= 0) throw errors.num(`${name} fits an exponential, so every y value must be greater than 0.`);
    return Math.log(value);
  });

const statistic = (value: number): Scalar => (Number.isFinite(value) ? value : errors.num('There are not enough points to work this out.'));

const fitTable = (fit: LeastSquares, withIntercept: boolean, verbose: boolean, map = (x: number) => x): ArrayValue => {
  const reversed = [...fit.coefficients].reverse();
  const first: Scalar[] = [...reversed.map(map), map(fit.intercept)];
  if (!verbose) return fromRows([first]);
  // With no spare points the line passes through them all and has no scatter to measure.
  const spread = (value: number): number => (fit.df === 0 ? 0 : value);
  const pad = (row: Scalar[]): Scalar[] => [
    ...row,
    ...Array.from({ length: first.length - row.length }, () => errors.na('LINEST has no value for this cell.')),
  ];
  return fromRows([
    first,
    [
      ...[...fit.standardErrors].reverse().map(spread),
      withIntercept ? spread(fit.interceptError) : errors.na('The intercept was fixed, so it has no uncertainty.'),
    ],
    pad([fit.rSquared, spread(fit.sigma)]),
    pad([statistic(fit.f), fit.df]),
    pad([fit.ssRegression, fit.ssResidual]),
  ]);
};

const FIT = (what: string): string =>
  `known_data_y a The y values (listed first) | known_data_x? a The x values; 1, 2, 3… if left out | ${what}`;
const TABLE = FIT('calculate_b? b FALSE to force the line through the origin | verbose? b TRUE for uncertainties and the other statistics');

fn('LINEST', TABLE,
  'Best straight line, with uncertainties. With verbose TRUE the rows are: slope and intercept; their standard errors; R² and the standard error of y; F and degrees of freedom; sums of squares.',
  'LINEST(B2:B11, A2:A11, TRUE, TRUE)', (ctx, yArg: Value, xArg?: Value, withIntercept = true, verbose = false) => {
    const { y, columns } = readFit(ctx, 'LINEST', yArg, xArg);
    return fitTable(leastSquares(y, columns, withIntercept), withIntercept, verbose);
  });
fn('LOGEST', TABLE, 'Best exponential y = b·m^x. Gives m, then b. The standard errors are those of ln m and ln b.', 'LOGEST(B2:B11, A2:A11)',
  (ctx, yArg: Value, xArg?: Value, withIntercept = true, verbose = false) => {
    const { y, columns } = readFit(ctx, 'LOGEST', yArg, xArg);
    return fitTable(leastSquares(logs('LOGEST', y), columns, withIntercept), withIntercept, verbose, Math.exp);
  });

const predict = (
  ctx: Ctx, name: string, yArg: Value, xArg: Value | undefined, newArg: Value | undefined,
  withIntercept: boolean, exponential: boolean,
): ArrayValue => {
  const { y, columns, vertical } = readFit(ctx, name, yArg, xArg);
  const fit = leastSquares(exponential ? logs(name, y) : y, columns, withIntercept);
  const shape = toArray(ctx, newArg ?? xArg ?? yArg);
  const single = columns.length === 1;
  const points = newArg === undefined ? columns : single ? [fitNumbers(name, shape)] : split(fitNumbers(name, shape), shape.cols, vertical);
  if (points.length !== columns.length) throw errors.ref('The new x values need the same number of variables as the known ones.');
  const values = points[0].map((_, i) => {
    const value = fit.intercept + sum(fit.coefficients.map((c, j) => c * points[j][i]));
    return checkNumber(exponential ? Math.exp(value) : value);
  });
  if (single) return array(shape.rows, shape.cols, values);
  return vertical ? array(values.length, 1, values) : array(1, values.length, values);
};
const PREDICT = FIT('new_data_x? a Where to predict; the known x values if left out | b? b FALSE to force the fit through the origin (or through 1 for GROWTH)');
fn('TREND', PREDICT, 'y values on the best straight line.', 'TREND(B2:B11, A2:A11, D2:D5)', (ctx, y: Value, x?: Value, newX?: Value, b = true) =>
  predict(ctx, 'TREND', y, x, newX, b, false));
fn('GROWTH', PREDICT, 'y values on the best exponential.', 'GROWTH(B2:B11, A2:A11, D2:D5)', (ctx, y: Value, x?: Value, newX?: Value, b = true) =>
  predict(ctx, 'GROWTH', y, x, newX, b, true));

// --- Distributions ----------------------------------------------------------

const positive = (value: number, what: string): void => {
  if (value <= 0) throw errors.num(`The ${what} must be greater than 0.`);
};
fn('NORM.DIST', 'x n The value | mean n The mean | standard_deviation n The standard deviation | cumulative b TRUE for the probability of x or less, FALSE for the height of the curve',
  'The normal (bell curve) distribution.', 'NORM.DIST(1, 0, 1, TRUE)', (_ctx, x: number, centre: number, sd: number, cumulative: boolean) => {
    positive(sd, 'standard deviation');
    const z = (x - centre) / sd;
    return cumulative ? normalCdf(z) : normalPdf(z) / sd;
  });
const probability = (p: number): void => {
  if (p <= 0 || p >= 1) throw errors.num('The probability must be between 0 and 1.');
};
fn('NORM.INV', 'x n A probability between 0 and 1 | mean n The mean | standard_deviation n The standard deviation', 'The value with a given probability below it in a normal distribution.', 'NORM.INV(0.975, 0, 1)',
  (_ctx, p: number, centre: number, sd: number) => {
    probability(p);
    positive(sd, 'standard deviation');
    return centre + sd * normalInverse(p);
  });
fn('T.INV.2T', 'probability n Chance left in the two tails, 0.05 for 95% confidence | degrees_freedom n Degrees of freedom; n - 1 for a mean, n - 2 for a line', 'The t value for a confidence interval.', 'T.INV.2T(0.05, 4)',
  (_ctx, p: number, df: number) => {
    if (p <= 0 || p > 1) throw errors.num('The probability must be greater than 0 and at most 1.');
    if (df < 1) throw errors.num('There must be at least 1 degree of freedom.');
    return tInverseTwoTailed(p, Math.trunc(df));
  });
fn('CONFIDENCE.NORM', 'alpha n 0.05 for 95% confidence | standard_deviation n The standard deviation | pop_size n The number of measurements', 'Half the width of a confidence interval for a mean, using the normal distribution.', 'CONFIDENCE.NORM(0.05, 0.2, 25)',
  (_ctx, alpha: number, sd: number, size: number) => {
    probability(alpha);
    positive(sd, 'standard deviation');
    if (size < 1) throw errors.num('There must be at least one measurement.');
    return (-normalInverse(alpha / 2) * sd) / Math.sqrt(Math.trunc(size));
  });
fn('FREQUENCY', 'data a The numbers to count | classes a Upper limits of the bins', 'Counts how many numbers fall in each bin, for a histogram. Gives one extra count for numbers above the last limit.', 'FREQUENCY(B2:B51, D2:D8)',
  (ctx, data: Value, classes: Value) => {
    const values = numbers(ctx, [data]);
    const limits = numbers(ctx, [classes]);
    const order = limits.map((_, i) => i).sort((a, b) => limits[a] - limits[b] || a - b);
    const counts = new Array<number>(limits.length + 1).fill(0);
    for (const value of values) counts[order.find((i) => value <= limits[i]) ?? limits.length] += 1;
    return array(counts.length, 1, counts);
  });
