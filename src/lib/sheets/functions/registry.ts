/**
 * The function table. One entry supplies the calculation and everything the
 * interface shows: autocomplete, argument hints and the function list.
 */
import type { AstNode } from '../parser.ts';
import type { ArrayValue, RefValue, Scalar, Value } from '../values.ts';

export type FunctionCategory = 'Math' | 'Statistics' | 'Logic' | 'Lookup' | 'Text' | 'Date' | 'Info';

/**
 * How an argument reaches the calculation:
 * - n, t, b: one number, text or boolean, converted as Sheets would
 * - s: one value of any type; errors stop the function
 * - v: one value of any type, errors included
 * - a: a value, range or array, unread; an error stops the function
 * - A: the same, errors included
 * - r: must be a range of cells
 * - x: unevaluated, passed as a function to call when needed
 * - N: the raw syntax tree
 *
 * Inside ARRAYFORMULA, n t b s v run the function once per cell of a range.
 */
export type ParamKind = 'n' | 't' | 'b' | 's' | 'v' | 'a' | 'A' | 'r' | 'x' | 'N';

export interface Param {
  name: string;
  kind: ParamKind;
  optional: boolean;
  /** Part of the group at the end that may repeat. */
  repeats: boolean;
  description: string;
}

export interface Env {
  /** Lower case. */
  name: string;
  value: Value;
  parent: Env | null;
}

/** What formulas can ask of the workbook. The engine implements this. */
export interface Host {
  read(sheetId: string, row: number, col: number): Scalar;
  readArray(ref: RefValue): ArrayValue;
  /** Visits the cells that are not blank, column by column. */
  eachCell(ref: RefValue, visit: (value: Scalar, row: number, col: number) => void): void;
  sheetId(name: string): string | null;
  sheetSize(sheetId: string): { rows: number; cols: number };
  /** null when the name does not exist. Throws #REF! when its cells were deleted. */
  namedRange(name: string): RefValue | null;
  formulaAt(sheetId: string, row: number, col: number): string | null;
  isRowHidden(sheetId: string, row: number, byFilterOnly: boolean): boolean;
  now(): number;
  random(): number;
}

export interface Ctx {
  host: Host;
  sheetId: string;
  row: number;
  col: number;
  /** True inside ARRAYFORMULA and the functions that behave like it. */
  array: boolean;
  env: Env | null;
  depth: number;
  evaluate(node: AstNode, ctx: Ctx): Value;
}

// Each implementation declares the argument types its own params guarantee.
export type Implementation = (ctx: Ctx, ...args: any[]) => Value;

export interface FunctionDef {
  name: string;
  category: FunctionCategory;
  description: string;
  example: string;
  params: Param[];
  minArgs: number;
  maxArgs: number;
  /** Size of the repeating group, 0 when there is none. */
  repeat: number;
  run: Implementation;
  /** Recalculated on every change. */
  volatile: boolean;
  /** Reads cells that cannot be told from the formula's text. */
  dynamic: boolean;
  /** Treats its arguments as if inside ARRAYFORMULA. */
  arrayArgs: boolean;
  /** An argument left empty between commas counts as 0, not as the default. */
  emptyIsZero: boolean;
  /** Suggested display for the result when the cell has no format. */
  returns?: 'date' | 'datetime' | 'time';
}

export type Options = Partial<
  Pick<FunctionDef, 'volatile' | 'dynamic' | 'arrayArgs' | 'emptyIsZero' | 'returns'>
>;

const readParams = (text: string): Param[] =>
  text
    ? text.split(' | ').map((entry) => {
        const match = /^([\w.]+)(\?)?(\*)? ([ntbsvaArxN]) (.+)$/.exec(entry.trim());
        if (!match) throw new Error(`Bad parameter description: ${entry}`);
        return {
          name: match[1],
          optional: match[2] !== undefined,
          repeats: match[3] !== undefined,
          kind: match[4] as ParamKind,
          description: match[5],
        };
      })
    : [];

export const functions = new Map<string, FunctionDef>();

/**
 * Returns a function that adds entries to one category. `params` is written
 * "name kind description", joined by " | "; "?" marks an optional argument and
 * "*" one in the repeating group.
 */
export const category =
  (name: FunctionCategory) =>
  (
    names: string,
    params: string,
    description: string,
    example: string,
    run: Implementation,
    options: Options = {},
  ): void => {
    for (const functionName of names.split(' ')) {
      const list = readParams(params);
      const repeat = list.filter((param) => param.repeats).length;
      functions.set(functionName, {
        name: functionName,
        category: name,
        description,
        example,
        params: list,
        minArgs: list.filter((param) => !param.optional).length,
        maxArgs: repeat ? Infinity : list.length,
        repeat,
        run,
        volatile: false,
        dynamic: false,
        arrayArgs: false,
        emptyIsZero: false,
        ...options,
      });
    }
  };

export const paramAt = (def: FunctionDef, index: number): Param =>
  index < def.params.length
    ? def.params[index]
    : def.params[def.params.length - def.repeat + ((index - def.params.length) % def.repeat)];

/** "ROUND(value, [places])", as shown in hints. */
export const signature = (def: FunctionDef): string =>
  `${def.name}(${def.params.map((p) => (p.optional ? `[${p.name}]` : p.name)).join(', ')}${def.repeat ? ', …' : ''})`;
