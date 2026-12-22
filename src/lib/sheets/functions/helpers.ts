/** Shared ways of reading function arguments. */
import { toArray } from '../evaluate.ts';
import { parseNumberText } from '../parseInput.ts';
import { compare, errors, isArray, isError, isRef, toNumber, toText } from '../values.ts';
import type { ArrayValue, Scalar, Value } from '../values.ts';
import type { Ctx } from './registry.ts';

/**
 * The numbers in a list of arguments. Text, booleans and blanks inside a range
 * are skipped; the same things typed straight into the formula are converted.
 */
export const numbers = (ctx: Ctx, args: readonly (Value | undefined)[]): number[] => {
  const found: number[] = [];
  const visit = (value: Scalar): void => {
    if (typeof value === 'number') found.push(value);
    else if (isError(value)) throw value;
  };
  for (const arg of args) {
    if (arg === undefined) continue;
    if (isRef(arg)) ctx.host.eachCell(arg, visit);
    else if (isArray(arg)) arg.data.forEach(visit);
    else found.push(toNumber(arg as Scalar));
  }
  return found;
};

/** Every value in every argument, blanks included. */
export const allValues = (ctx: Ctx, args: readonly (Value | undefined)[]): Scalar[] =>
  args.flatMap((arg) => (arg === undefined ? [] : toArray(ctx, arg).data));

export const requireSome = (values: number[]): number[] => {
  if (!values.length) throw errors.div0('There are no numbers in this range. Numbers stored as text do not count.');
  return values;
};

/** Pairs of numbers for a fit or a correlation; a row with a gap is left out. */
export const numberPairs = (ctx: Ctx, yArg: Value, xArg: Value): { x: number[]; y: number[] } => {
  const ys = toArray(ctx, yArg);
  const xs = toArray(ctx, xArg);
  if (ys.data.length !== xs.data.length) {
    throw errors.na(`The two ranges need the same number of cells, but have ${ys.data.length} and ${xs.data.length}.`);
  }
  const x: number[] = [];
  const y: number[] = [];
  ys.data.forEach((yValue, i) => {
    const xValue = xs.data[i];
    if (isError(yValue)) throw yValue;
    if (isError(xValue)) throw xValue;
    if (typeof yValue === 'number' && typeof xValue === 'number') {
      y.push(yValue);
      x.push(xValue);
    }
  });
  if (!x.length) throw errors.div0('There are no pairs of numbers in these ranges.');
  return { x, y };
};

/** Text with ? and * wildcards; ~ makes the next one ordinary. */
export const wildcard = (pattern: string): RegExp => {
  let source = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === '~' && /[*?~]/.test(pattern[i + 1] ?? '')) {
      i += 1;
      source += `\\${pattern[i] === '~' ? 'x7e' : pattern[i]}`;
    } else if (char === '*') source += '[\\s\\S]*';
    else if (char === '?') source += '[\\s\\S]';
    else source += char.replace(/[.+^${}()|[\]\\/]/, '\\$&');
  }
  return new RegExp(`^${source}$`, 'iu');
};

/** COUNTIF-style conditions: 5, "x", ">2", "<>", "run*". */
export const criterion = (condition: Scalar): ((value: Scalar) => boolean) => {
  if (isError(condition)) return (value) => isError(value) && value.code === condition.code;
  if (condition === null) return () => false;
  if (typeof condition !== 'string') return (value) => value === condition;
  const [, op, operand] = /^(<>|<=|>=|=|<|>)?([\s\S]*)$/.exec(condition)!;
  if (operand === '') {
    if (op === '<>') return (value) => value !== null;
    if (op === '=') return (value) => value === null;
    if (op) return () => false;
    return (value) => value === null || value === '';
  }
  const number = parseNumberText(operand)?.value;
  const boolean = /^true$/i.test(operand) ? true : /^false$/i.test(operand) ? false : undefined;
  if (op === undefined || op === '=' || op === '<>') {
    const pattern = number === undefined && boolean === undefined ? wildcard(operand) : null;
    const equal = (value: Scalar): boolean =>
      pattern ? typeof value === 'string' && pattern.test(value) : value === (number ?? boolean);
    return op === '<>' ? (value) => !equal(value) : equal;
  }
  const target = number ?? boolean ?? operand;
  return (value) => {
    if (value === null || isError(value) || typeof value !== typeof target) return false;
    const order = compare(value, target);
    return op === '<' ? order < 0 : op === '<=' ? order <= 0 : op === '>' ? order > 0 : order >= 0;
  };
};

/** Positions that meet every (range, condition) pair, for the …IFS functions. */
export const matchingPositions = (
  ctx: Ctx,
  pairs: readonly (Value | Scalar)[],
  shape?: ArrayValue,
): number[] => {
  const ranges: ArrayValue[] = [];
  const tests: ((value: Scalar) => boolean)[] = [];
  for (let i = 0; i < pairs.length; i += 2) {
    ranges.push(toArray(ctx, pairs[i] as Value));
    tests.push(criterion(pairs[i + 1] as Scalar));
  }
  const first = shape ?? ranges[0];
  if (ranges.some((range) => range.rows !== first.rows || range.cols !== first.cols)) {
    throw errors.value('Every range in this function must be the same size.');
  }
  const found: number[] = [];
  for (let i = 0; i < first.data.length; i += 1) {
    if (ranges.every((range, j) => tests[j](range.data[i]))) found.push(i);
  }
  return found;
};

export const joinText = (values: readonly Scalar[], delimiter: string): string =>
  values.map(toText).join(delimiter);
