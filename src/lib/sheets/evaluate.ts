/** Walks a formula's syntax tree and works out its value. */
import { MAX_COLS, MAX_ROWS } from './address.ts';
import { functions, paramAt } from './functions/registry.ts';
import type { Ctx, FunctionDef, Param } from './functions/registry.ts';
import type { AstNode, BinaryOp, RefNode } from './parser.ts';
import { refRange } from './rewrite.ts';
import {
  CellError,
  array,
  checkNumber,
  compare,
  errors,
  isArray,
  isError,
  isLambda,
  isRef,
  toBoolean,
  toNumber,
  toText,
} from './values.ts';
import type { ArrayValue, ErrorCode, RefValue, Scalar, Value } from './values.ts';

/** Larger results are refused rather than freezing the page. */
export const MAX_RESULT_CELLS = 2_000_000;

export const isMulti = (value: Value): value is ArrayValue | RefValue =>
  (isRef(value) && (value.r1 !== value.r2 || value.c1 !== value.c2)) || isArray(value);

export const toArray = (ctx: Ctx, value: Value): ArrayValue => {
  if (isRef(value)) return ctx.host.readArray(value);
  if (isArray(value)) return value;
  if (isLambda(value)) throw errors.value('A LAMBDA cannot be used as a value here.');
  return array(1, 1, [value]);
};

/**
 * One value where one is needed. A formula that reads a whole column gets the
 * cell in its own row, as in Sheets; ARRAYFORMULA is what makes it use them all.
 */
export const toScalar = (ctx: Ctx, value: Value): Scalar => {
  if (isRef(value)) {
    const { sheetId, r1, c1, r2, c2 } = value;
    if (r1 === r2 && c1 === c2) return ctx.host.read(sheetId, r1, c1);
    if (c1 === c2 && ctx.row >= r1 && ctx.row <= r2) return ctx.host.read(sheetId, ctx.row, c1);
    if (r1 === r2 && ctx.col >= c1 && ctx.col <= c2) return ctx.host.read(sheetId, r1, ctx.col);
    throw errors.value(
      'One value was expected here, but this is a whole range. Point at a single cell, or wrap the formula in ARRAYFORMULA( ).',
    );
  }
  if (isArray(value)) return value.data.length ? value.data[0] : null;
  if (isLambda(value)) throw errors.value('A LAMBDA must be called with values, as in LAMBDA(x, x + 1)(5).');
  return value;
};

/** Runs `calculate` and turns a thrown cell error into an ordinary value. */
export const guard = <T extends Value>(calculate: () => T): T | CellError => {
  try {
    return calculate();
  } catch (error) {
    if (isError(error)) return error;
    throw error;
  }
};

const OUT_OF_SIZE = errors.na('The ranges in this formula are different sizes, so there is no value for this cell.');

/** Applies `calculate` to matching cells. A single row, column or value stretches to fit. */
export const lift = (
  ctx: Ctx,
  values: Value[],
  calculate: (cells: Scalar[]) => Value,
): ArrayValue => {
  const arrays = values.map((value) => toArray(ctx, value));
  const rows = Math.max(...arrays.map((a) => a.rows));
  const cols = Math.max(...arrays.map((a) => a.cols));
  if (rows * cols > MAX_RESULT_CELLS) throw errors.value('This result has too many cells.');
  const data = new Array<Scalar>(rows * cols);
  const cells = new Array<Scalar>(arrays.length);
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      let fits = true;
      for (let i = 0; i < arrays.length; i += 1) {
        const a = arrays[i];
        const r = a.rows === 1 ? 0 : row;
        const c = a.cols === 1 ? 0 : col;
        if (r >= a.rows || c >= a.cols) fits = false;
        else cells[i] = a.data[r * a.cols + c];
      }
      data[row * cols + col] = fits ? guard(() => toScalar(ctx, calculate(cells.slice()))) : OUT_OF_SIZE;
    }
  }
  return array(rows, cols, data);
};

const power = (base: number, exponent: number): number => {
  if (base === 0 && exponent < 0) throw errors.div0('Zero to a negative power divides by zero.');
  if (base < 0 && !Number.isInteger(exponent)) {
    throw errors.num('A negative number to a fractional power is not a real number.');
  }
  return checkNumber(base ** exponent);
};

const applyBinary = (op: BinaryOp, left: Scalar, right: Scalar): Scalar => {
  switch (op) {
    case '+':
      return checkNumber(toNumber(left) + toNumber(right));
    case '-':
      return checkNumber(toNumber(left) - toNumber(right));
    case '*':
      return checkNumber(toNumber(left) * toNumber(right));
    case '/': {
      const top = toNumber(left);
      const bottom = toNumber(right);
      if (bottom === 0) {
        throw errors.div0(
          right === null
            ? 'This divides by an empty cell, which counts as zero.'
            : 'This divides by zero.',
        );
      }
      return checkNumber(top / bottom);
    }
    case '^':
      return power(toNumber(left), toNumber(right));
    case '&':
      return toText(left) + toText(right);
    case '=':
      return compare(left, right) === 0;
    case '<>':
      return compare(left, right) !== 0;
    case '<':
      return compare(left, right) < 0;
    case '<=':
      return compare(left, right) <= 0;
    case '>':
      return compare(left, right) > 0;
    case '>=':
      return compare(left, right) >= 0;
  }
};

const applyUnary = (op: '+' | '-' | '%', value: Scalar): Scalar => {
  if (op === '+') {
    if (isError(value)) throw value;
    return value;
  }
  const number = toNumber(value);
  return op === '-' ? checkNumber(-number) : number / 100;
};

export const resolveRef = (ctx: Ctx, node: RefNode): RefValue => {
  const sheetId = node.sheet === undefined ? ctx.sheetId : ctx.host.sheetId(node.sheet);
  if (sheetId === null) throw errors.ref(`There is no sheet named "${node.sheet}".`);
  const range = refRange(node);
  const size = ctx.host.sheetSize(sheetId);
  if (range.r1 >= size.rows || range.c1 >= size.cols) {
    throw errors.ref('This refers to a cell beyond the edge of the sheet.');
  }
  return {
    kind: 'ref',
    sheetId,
    r1: range.r1,
    c1: range.c1,
    r2: Math.min(range.r2, size.rows - 1),
    c2: Math.min(range.c2, size.cols - 1),
  };
};

const editDistance = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
};

/** The function a misspelt name probably meant, or null. */
export const suggestFunction = (name: string): string | null => {
  let best: string | null = null;
  let bestDistance = Math.min(3, Math.ceil(name.length / 2));
  for (const candidate of functions.keys()) {
    const distance = editDistance(name.toUpperCase(), candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
};

const lookUpEnv = (ctx: Ctx, name: string): Value | undefined => {
  const key = name.toLowerCase();
  for (let env = ctx.env; env; env = env.parent) if (env.name === key) return env.value;
  return undefined;
};

const SCALAR_KINDS = 'ntbsv';

const convert = (param: Param, value: Scalar): Scalar => {
  switch (param.kind) {
    case 'n':
      return toNumber(value);
    case 't':
      return toText(value);
    case 'b':
      return toBoolean(value);
    case 's':
      if (isError(value)) throw value;
      return value;
    default:
      return value;
  }
};

const plural = (count: number): string => `${count} argument${count === 1 ? '' : 's'}`;

const checkArity = (def: FunctionDef, count: number): void => {
  const extra = count - def.params.length;
  const wholeGroups = def.repeat < 2 || (extra > 0 ? extra % def.repeat === 0 : extra === 0 || -extra >= def.repeat);
  if (count >= def.minArgs && count <= def.maxArgs && wholeGroups) return;
  if (count >= def.minArgs && !wholeGroups) {
    const group = def.params.slice(-def.repeat).map((param) => param.name).join(' and ');
    throw errors.na(`Wrong number of arguments to ${def.name}. ${group} must be given together, and one is missing.`);
  }
  const expected = def.minArgs === def.maxArgs
      ? plural(def.minArgs)
      : def.maxArgs === Infinity
        ? `at least ${plural(def.minArgs)}`
        : `between ${def.minArgs} and ${plural(def.maxArgs)}`;
  throw errors.na(`Wrong number of arguments to ${def.name}. It takes ${expected}, but got ${count}.`);
};

const callFunction = (def: FunctionDef, nodes: AstNode[], outer: Ctx): Value => {
  checkArity(def, nodes.length);
  const ctx = def.arrayArgs && !outer.array ? { ...outer, array: true } : outer;
  const args = new Array<unknown>(nodes.length);
  let lifted: number[] | null = null;
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    const param = paramAt(def, i);
    if (param.kind === 'N') args[i] = node;
    else if (param.kind === 'x') args[i] = () => evaluate(node, ctx);
    else if (node.type === 'empty') {
      args[i] = param.optional && !def.emptyIsZero ? undefined : convert(param, null);
    } else if (SCALAR_KINDS.includes(param.kind)) {
      const value = param.kind === 'v' ? guard(() => evaluate(node, ctx)) : evaluate(node, ctx);
      if (ctx.array && isMulti(value)) {
        (lifted ??= []).push(i);
        args[i] = value;
      } else {
        args[i] = param.kind === 'v' ? guard(() => toScalar(ctx, value)) : convert(param, toScalar(ctx, value));
      }
    } else if (param.kind === 'A') args[i] = guard(() => evaluate(node, ctx));
    else {
      const value = evaluate(node, ctx);
      if (isError(value)) throw value;
      if (param.kind === 'r' && !isRef(value)) {
        throw errors.na(`${def.name} needs a range of cells for "${param.name}".`);
      }
      args[i] = value;
    }
  }
  if (!lifted) return def.run(ctx, ...args);
  const positions = lifted;
  return lift(ctx, positions.map((i) => args[i] as Value), (cells) => {
    const each = args.slice();
    positions.forEach((position, i) => {
      each[position] = convert(paramAt(def, position), cells[i]);
    });
    return def.run(ctx, ...each);
  });
};

const buildArray = (rows: AstNode[][], ctx: Ctx): ArrayValue => {
  const bands = rows.map((row) => {
    const parts = row.map((node) => toArray(ctx, guard(() => evaluate(node, ctx))));
    if (parts.some((part) => part.rows !== parts[0].rows)) {
      throw errors.value('The parts of this array { } have different numbers of rows.');
    }
    const cols = parts.reduce((total, part) => total + part.cols, 0);
    const data: Scalar[] = [];
    for (let r = 0; r < parts[0].rows; r += 1) {
      for (const part of parts) for (let c = 0; c < part.cols; c += 1) data.push(part.data[r * part.cols + c]);
    }
    return array(parts[0].rows, cols, data);
  });
  if (!bands.length) return array(1, 1, [null]);
  if (bands.some((band) => band.cols !== bands[0].cols)) {
    throw errors.value('The rows of this array { } have different numbers of columns.');
  }
  return array(
    bands.reduce((total, band) => total + band.rows, 0),
    bands[0].cols,
    bands.length === 1 ? bands[0].data : bands.flatMap((band) => band.data),
  );
};

/** May throw a CellError; `guard` turns that into a value. */
export const evaluate = (node: AstNode, ctx: Ctx): Value => {
  switch (node.type) {
    case 'number':
    case 'text':
    case 'boolean':
      return node.value;
    case 'empty':
      return null;
    case 'error':
      if (node.code === '#REF!') throw errors.ref('This formula referred to cells that have been deleted.');
      throw new CellError(node.code as ErrorCode, `${node.code} is written in the formula.`);
    case 'ref':
      return resolveRef(ctx, node);
    case 'name': {
      const local = lookUpEnv(ctx, node.name);
      if (local !== undefined) return local;
      const range = ctx.host.namedRange(node.name);
      if (range) return range;
      throw errors.name(
        functions.has(node.name.toUpperCase())
          ? `${node.name.toUpperCase()} is a function, so it needs brackets: ${node.name.toUpperCase()}( ).`
          : `"${node.name}" is not a cell, a named range or a function. If it is text, put it in double quotes.`,
      );
    }
    case 'unary': {
      const value = evaluate(node.arg, ctx);
      if (ctx.array && isMulti(value)) return lift(ctx, [value], ([cell]) => applyUnary(node.op, cell));
      return applyUnary(node.op, toScalar(ctx, value));
    }
    case 'binary': {
      const left = evaluate(node.left, ctx);
      const right = evaluate(node.right, ctx);
      if (ctx.array && (isMulti(left) || isMulti(right))) {
        return lift(ctx, [left, right], ([a, b]) => applyBinary(node.op, a, b));
      }
      return applyBinary(node.op, toScalar(ctx, left), toScalar(ctx, right));
    }
    case 'range': {
      const left = evaluate(node.left, ctx);
      const right = evaluate(node.right, ctx);
      if (isError(left)) throw left;
      if (isError(right)) throw right;
      if (!isRef(left) || !isRef(right) || left.sheetId !== right.sheetId) {
        throw errors.value('Both sides of ":" must be cells on the same sheet.');
      }
      return {
        kind: 'ref',
        sheetId: left.sheetId,
        r1: Math.min(left.r1, right.r1),
        c1: Math.min(left.c1, right.c1),
        r2: Math.max(left.r2, right.r2),
        c2: Math.max(left.c2, right.c2),
      };
    }
    case 'array':
      return buildArray(node.rows, ctx);
    case 'call': {
      const local = ctx.env && lookUpEnv(ctx, node.name);
      if (local && isLambda(local)) return local.call(node.args.map((arg) => evaluate(arg, ctx)));
      const def = functions.get(node.name);
      if (def) return callFunction(def, node.args, ctx);
      const close = suggestFunction(node.name);
      throw errors.name(`There is no function called ${node.name}.${close ? ` Did you mean ${close}?` : ''}`);
    }
    case 'apply': {
      const target = evaluate(node.target, ctx);
      if (isError(target)) throw target;
      if (!isLambda(target)) throw errors.value('Only a LAMBDA can be followed by brackets like this.');
      return target.call(node.args.map((arg) => evaluate(arg, ctx)));
    }
  }
};

/** A reference written as text, for INDIRECT. */
export const refFromNode = (ctx: Ctx, node: AstNode): RefValue | null => {
  if (node.type === 'ref') return resolveRef(ctx, node);
  if (node.type === 'name') return ctx.host.namedRange(node.name);
  return null;
};

export const inGrid = (row: number, col: number): boolean =>
  row >= 0 && col >= 0 && row < MAX_ROWS && col < MAX_COLS;
