/**
 * The values a formula can produce, and the rules for turning one kind into
 * another. These follow Google Sheets: "5"+1 is 6, blanks count as 0 or "",
 * and text that is not a number gives #VALUE!.
 */
import { cellName } from './address.ts';
import { parseNumberText } from './parseInput.ts';

export type ErrorCode =
  | '#DIV/0!'
  | '#N/A'
  | '#NAME?'
  | '#NUM!'
  | '#REF!'
  | '#VALUE!'
  | '#ERROR!';

export interface ErrorOrigin {
  sheetId: string;
  row: number;
  col: number;
}

/**
 * An error is an ordinary value: it is stored in cells and copied by formulas
 * that read them. `message` says what went wrong in plain English and `origin`
 * is the cell where it first happened. Functions may also throw one.
 */
export class CellError {
  readonly code: ErrorCode;
  readonly message: string;
  readonly origin: ErrorOrigin | null;

  constructor(code: ErrorCode, message: string, origin: ErrorOrigin | null = null) {
    this.code = code;
    this.message = message;
    this.origin = origin;
  }
}

export type Scalar = number | string | boolean | null | CellError;

/** A rectangular result, stored row by row. */
export interface ArrayValue {
  kind: 'array';
  rows: number;
  cols: number;
  data: Scalar[];
}

/** A reference that has not been read yet, so ROW, OFFSET and SUMIF can use its position. */
export interface RefValue {
  kind: 'ref';
  sheetId: string;
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export interface LambdaValue {
  kind: 'lambda';
  arity: number;
  call(args: Value[]): Value;
}

export type Value = Scalar | ArrayValue | RefValue | LambdaValue;

export const isError = (value: unknown): value is CellError => value instanceof CellError;

const hasKind = (value: Value, kind: string): boolean =>
  typeof value === 'object' && value !== null && 'kind' in value && value.kind === kind;
export const isArray = (value: Value): value is ArrayValue => hasKind(value, 'array');
export const isRef = (value: Value): value is RefValue => hasKind(value, 'ref');
export const isLambda = (value: Value): value is LambdaValue => hasKind(value, 'lambda');

export const array = (rows: number, cols: number, data: Scalar[]): ArrayValue => ({
  kind: 'array',
  rows,
  cols,
  data,
});

export const fromRows = (rows: Scalar[][]): ArrayValue =>
  array(rows.length, rows[0]?.length ?? 0, rows.flat());

export const toRows = (value: ArrayValue): Scalar[][] =>
  Array.from({ length: value.rows }, (_, row) =>
    value.data.slice(row * value.cols, (row + 1) * value.cols),
  );

export const errors = {
  div0: (message = 'This divides by zero. Check whether the divisor is 0 or an empty cell.') =>
    new CellError('#DIV/0!', message),
  na: (message = 'No value is available.') => new CellError('#N/A', message),
  name: (message: string) => new CellError('#NAME?', message),
  num: (message = 'The result is not a real number, or it is too large to store.') =>
    new CellError('#NUM!', message),
  ref: (message: string) => new CellError('#REF!', message),
  value: (message: string) => new CellError('#VALUE!', message),
  parse: (message: string) => new CellError('#ERROR!', message),
};

export const CIRCULAR_MESSAGE =
  'Circular dependency: this formula depends on its own cell, directly or through other cells.';

/** Numbers as `&` and CONCATENATE write them: up to 15 significant digits. */
export const numberToText = (value: number): string => {
  const rounded = Number(value.toPrecision(15));
  if (rounded === 0) return '0';
  return String(rounded).replace(/e([+-])(\d+)$/, (_, sign: string, digits: string) =>
    `E${sign}${digits.padStart(2, '0')}`,
  );
};

export const toText = (value: Scalar): string => {
  if (isError(value)) throw value;
  if (value === null) return '';
  if (typeof value === 'number') return numberToText(value);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return value;
};

export const toNumber = (value: Scalar): number => {
  if (typeof value === 'number') return value;
  if (value === null) return 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (isError(value)) throw value;
  const parsed = parseNumberText(value);
  if (parsed) return parsed.value;
  throw errors.value(
    value === ''
      ? 'A number was expected here, but this is empty text ("").'
      : `A number was expected here, but "${value}" is text and cannot be read as a number.`,
  );
};

export const toBoolean = (value: Scalar): boolean => {
  if (typeof value === 'boolean') return value;
  if (value === null) return false;
  if (typeof value === 'number') return value !== 0;
  if (isError(value)) throw value;
  if (/^true$/i.test(value)) return true;
  if (/^false$/i.test(value)) return false;
  throw errors.value(`TRUE or FALSE was expected here, but "${value}" is text.`);
};

/** Results that overflowed or have no real value become #NUM!. */
export const checkNumber = (value: number): number => {
  if (Number.isFinite(value)) return value === 0 ? 0 : value;
  throw errors.num();
};

const typeRank = (value: Scalar): number =>
  typeof value === 'number' ? 0 : typeof value === 'string' ? 1 : 2;

const collator = new Intl.Collator('en', { sensitivity: 'accent' });

const blankLike = (other: Scalar): Scalar =>
  typeof other === 'string' ? '' : typeof other === 'boolean' ? false : 0;

/**
 * Order for =, < and sorting: numbers, then text (ignoring case), then
 * booleans. A blank takes whichever empty value suits the other side.
 */
export const compare = (left: Scalar, right: Scalar): number => {
  if (isError(left)) throw left;
  if (isError(right)) throw right;
  const a = left === null ? blankLike(right) : left;
  const b = right === null ? blankLike(left) : right;
  const rank = typeRank(a) - typeRank(b);
  if (rank !== 0) return rank;
  if (typeof a === 'string') return collator.compare(a, b as string);
  return Number(a) - Number(b);
};

/** Blanks always sort last, whichever way the sort runs. */
export const sortCompare = (a: Scalar, b: Scalar, ascending: boolean): number => {
  const aLast = a === null || isError(a);
  const bLast = b === null || isError(b);
  if (aLast || bLast) return Number(aLast) - Number(bLast);
  return ascending ? compare(a, b) : compare(b, a);
};

/** Identity for UNIQUE and similar: type matters. */
export const identityKey = (value: Scalar): string =>
  value === null
    ? '_'
    : isError(value)
      ? `e${value.code}`
      : `${typeof value === 'number' ? 'n' : typeof value === 'string' ? 's' : 'b'}${value}`;

export interface ErrorExplanation {
  title: string;
  /** What happened in this cell. */
  cause: string;
  /** What to try next. */
  advice: string;
  /** Set when the error was copied from another cell, e.g. "B4". */
  cameFrom: string | null;
}

const ADVICE: Record<ErrorCode, [title: string, advice: string]> = {
  '#DIV/0!': ['Divide by zero', 'Fill in the empty cell, or check that the formula points at the right one.'],
  '#N/A': ['Value not available', 'Check the value you are looking up and the range you are searching.'],
  '#NAME?': ['Name not recognised', 'Check the spelling. Text inside a formula needs double quotes.'],
  '#NUM!': ['Not a valid number', 'Check the inputs, for example a negative number inside SQRT or LN.'],
  '#REF!': ['Reference problem', 'Edit the formula so that it points at cells it can use.'],
  '#VALUE!': ['Wrong kind of value', 'Check for text where a number should be, such as "2.5 m" typed with its unit.'],
  '#ERROR!': ['Formula not understood', 'Look for a missing bracket, comma or operator.'],
};

export const explainError = (error: CellError, at?: ErrorOrigin): ErrorExplanation => {
  const [title, advice] = ADVICE[error.code];
  const origin = error.origin;
  const elsewhere =
    origin && at && (origin.sheetId !== at.sheetId || origin.row !== at.row || origin.col !== at.col);
  return {
    title,
    cause: error.message,
    advice,
    cameFrom: elsewhere ? cellName(origin.row, origin.col) : null,
  };
};
