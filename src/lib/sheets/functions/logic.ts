import { guard, isMulti, lift, toArray, toScalar } from '../evaluate.ts';
import type { AstNode } from '../parser.ts';
import { array, compare, errors, isArray, isError, isLambda, isRef, toBoolean } from '../values.ts';
import type { LambdaValue, Scalar, Value } from '../values.ts';
import { category } from './registry.ts';
import type { Ctx, Env } from './registry.ts';

const fn = category('Logic');

type Lazy = () => Value;

fn('IF', 'logical_expression A A question with a TRUE or FALSE answer | value_if_true x Used when it is TRUE | value_if_false? x Used when it is FALSE',
  'Chooses between two values.', 'IF(B2>2, "long", "short")', (ctx, test: Value, yes: Lazy, no: Lazy = () => false) => {
    if (ctx.array && isMulti(test)) {
      return lift(ctx, [test, guard(yes), guard(no)], ([t, a, b]) => (toBoolean(t) ? a : b));
    }
    return toBoolean(toScalar(ctx, test)) ? yes() : no();
  });

fn('IFS', 'condition1 x A question with a TRUE or FALSE answer | value1 x Used when it is TRUE | condition2?* x The next question | value2?* x Its value',
  'The value for the first condition that is TRUE.', 'IFS(B2<1, "short", B2<2, "medium", TRUE, "long")', (ctx, ...args: Lazy[]) => {
    const none = (): never => {
      throw errors.na('None of the conditions is TRUE. A last pair of TRUE and a value covers everything else.');
    };
    if (ctx.array) {
      const values = args.map(guard);
      if (values.some(isMulti)) {
        return lift(ctx, values, (cells) => {
          for (let i = 0; i < cells.length; i += 2) if (toBoolean(cells[i])) return cells[i + 1];
          return none();
        });
      }
    }
    for (let i = 0; i < args.length; i += 2) if (toBoolean(toScalar(ctx, args[i]()))) return args[i + 1]();
    return none();
  });

fn('SWITCH', 'expression A The value to compare | case1 x The first possible value | value1 x The result for it | case2_or_default?* x More cases and results; a single one at the end is the default',
  'Compares one value with a list of cases.', 'SWITCH(A2, 1, "low", 2, "high", "other")', (ctx, subject: Value, ...args: Lazy[]) => {
    const choose = (value: Scalar, item: (i: number) => Value): Value => {
      if (isError(value)) throw value;
      for (let i = 0; i + 1 < args.length; i += 2) if (compare(value, toScalar(ctx, item(i))) === 0) return item(i + 1);
      if (args.length % 2) return item(args.length - 1);
      throw errors.na('The value matches none of the cases, and there is no default.');
    };
    if (ctx.array && isMulti(subject)) {
      return lift(ctx, [subject, ...args.map(guard)], ([value, ...cells]) => choose(value, (i) => cells[i]));
    }
    return choose(toScalar(ctx, subject), (i) => args[i]());
  });

const truths = (ctx: Ctx, args: Value[]): boolean[] => {
  const found: boolean[] = [];
  const visit = (value: Scalar): void => {
    if (isError(value)) throw value;
    if (typeof value === 'boolean' || typeof value === 'number') found.push(Boolean(value));
  };
  for (const arg of args) {
    if (isRef(arg)) ctx.host.eachCell(arg, visit);
    else if (isArray(arg)) arg.data.forEach(visit);
    else found.push(toBoolean(arg as Scalar));
  }
  if (!found.length) throw errors.value('There are no TRUE or FALSE values here.');
  return found;
};
const CONDITIONS = 'logical_expression1 a A question with a TRUE or FALSE answer | logical_expression2?* a More questions';
fn('AND', CONDITIONS, 'TRUE when every condition is TRUE.', 'AND(B2>1, B2<3)', (ctx, ...args: Value[]) => truths(ctx, args).every(Boolean));
fn('OR', CONDITIONS, 'TRUE when at least one condition is TRUE.', 'OR(B2<1, B2>3)', (ctx, ...args: Value[]) => truths(ctx, args).some(Boolean));
fn('XOR', CONDITIONS, 'TRUE when an odd number of conditions are TRUE.', 'XOR(A2>1, B2>1)', (ctx, ...args: Value[]) => truths(ctx, args).filter(Boolean).length % 2 === 1);
fn('NOT', 'logical_expression b TRUE or FALSE', 'Swaps TRUE and FALSE.', 'NOT(B2>2)', (_ctx, value: boolean) => !value);
fn('TRUE', '', 'The value TRUE.', 'TRUE()', () => true);
fn('FALSE', '', 'The value FALSE.', 'FALSE()', () => false);
fn('NA', '', 'The error #N/A, to mark data that is missing.', 'NA()', () => {
  throw errors.na('This cell is marked as not available with NA( ).');
});

const replaceErrors = (ctx: Ctx, value: Value, fallback: Lazy, applies: (value: Scalar) => boolean): Value => {
  if (!isMulti(value)) {
    const single = isLambda(value) ? value : guard(() => toScalar(ctx, value));
    return isError(single) && applies(single) ? fallback() : single;
  }
  const values = toArray(ctx, value);
  if (!values.data.some(applies)) return values;
  return lift(ctx, [values, guard(fallback)], ([cell, other]) => (applies(cell) ? other : cell));
};
fn('IFERROR', 'value A The value to use when it is not an error | value_if_error? x Used in place of an error; blank if left out',
  'Replaces an error with something else. It hides every error, including mistakes in the formula.', 'IFERROR(A2/B2, "no data")',
  (ctx, value: Value, fallback: Lazy = () => null) => replaceErrors(ctx, value, fallback, isError));
fn('IFNA', 'value A The value to use when it is not #N/A | value_if_na x Used in place of #N/A', 'Replaces #N/A with something else and leaves other errors alone.', 'IFNA(VLOOKUP(A2, D2:E9, 2, FALSE), "not found")',
  (ctx, value: Value, fallback: Lazy) => replaceErrors(ctx, value, fallback, (cell) => isError(cell) && cell.code === '#N/A'));

const nameOf = (node: AstNode, functionName: string): string => {
  if (node.type === 'name') return node.name.toLowerCase();
  throw errors.name(`${functionName} needs a plain name here, such as x or mass. A name cannot look like a cell address.`);
};
const bind = (env: Env | null, name: string, value: Value): Env => ({ name, value, parent: env });

fn('LET', 'name1 N A name | value_expression1 N What the name stands for | formula_or_name2* N The formula to work out, or another name and value first',
  'Gives names to parts of a formula.', 'LET(m, B2, v, C2, 0.5*m*v^2)', (ctx, ...nodes: AstNode[]) => {
    if (nodes.length % 2 === 0) throw errors.na('LET needs pairs of names and values, then one formula at the end.');
    let inner = ctx;
    for (let i = 0; i + 1 < nodes.length; i += 2) {
      const name = nameOf(nodes[i], 'LET');
      const value = guard(() => ctx.evaluate(nodes[i + 1], inner));
      inner = { ...inner, env: bind(inner.env, name, value) };
    }
    return ctx.evaluate(nodes[nodes.length - 1], inner);
  });

const MAX_CALL_DEPTH = 200;
fn('LAMBDA', 'name_or_formula* N Names for the inputs, then the formula', 'Makes your own function, to call straight away or give to MAP.', 'LAMBDA(x, x^2 + 1)(3)', (ctx, ...nodes: AstNode[]): LambdaValue => {
  const names = nodes.slice(0, -1).map((node) => nameOf(node, 'LAMBDA'));
  const body = nodes[nodes.length - 1];
  return {
    kind: 'lambda',
    arity: names.length,
    call: (args) => {
      if (args.length !== names.length) throw errors.na(`This LAMBDA takes ${names.length} values, but got ${args.length}.`);
      if (ctx.depth > MAX_CALL_DEPTH) throw errors.num('This LAMBDA calls itself too many times.');
      const env = names.reduce<Env | null>((inner, name, i) => bind(inner, name, args[i]), ctx.env);
      return ctx.evaluate(body, { ...ctx, env, depth: ctx.depth + 1 });
    },
  };
});

fn('MAP', 'array1 A The values to work through | array_or_lambda* A More arrays the same size, then a LAMBDA with one name for each array', 'Runs a LAMBDA on every value of an array.', 'MAP(B2:B11, LAMBDA(t, t^2))', (ctx, ...args: Value[]) => {
  const lambda = args.pop()!;
  if (isError(lambda)) throw lambda;
  if (!isLambda(lambda)) throw errors.na('The last input of MAP must be a LAMBDA.');
  const arrays = args.map((arg) => toArray(ctx, arg));
  const [first] = arrays;
  if (arrays.some((a) => a.rows !== first.rows || a.cols !== first.cols)) throw errors.value('Every array in MAP must be the same size.');
  return array(first.rows, first.cols, first.data.map((_, i) => guard(() => toScalar(ctx, lambda.call(arrays.map((a) => a.data[i]))))));
});
