/**
 * Formula text to a syntax tree. Every reference keeps its position in the
 * text, so references can be rewritten without disturbing how the person typed
 * the rest of the formula (see rewrite.ts).
 *
 * Precedence, tightest first: reference `:`, `%`, unary minus, `^`, `* /`,
 * `+ -`, `&`, comparisons. Unary minus binds tighter than `^`, so =-2^2 is 4.
 */
import { MAX_COLS, MAX_ROWS, colIndex } from './address.ts';

/** One corner of a reference. A null row or column is open, as in A:A or A2:A. */
export interface RefCorner {
  row: number | null;
  col: number | null;
  absRow: boolean;
  absCol: boolean;
}

export interface RefNode {
  type: 'ref';
  /** As typed, without quotes; undefined means the formula's own sheet. */
  sheet?: string;
  start: number;
  end: number;
  a: RefCorner;
  /** Absent for a single cell. */
  b?: RefCorner;
}

export type BinaryOp = '+' | '-' | '*' | '/' | '^' | '&' | '=' | '<>' | '<' | '<=' | '>' | '>=';

export type AstNode =
  | { type: 'number'; value: number }
  | { type: 'text'; value: string }
  | { type: 'boolean'; value: boolean }
  | { type: 'error'; code: string }
  | { type: 'empty' }
  | RefNode
  | { type: 'name'; name: string; start: number; end: number }
  | { type: 'unary'; op: '+' | '-' | '%'; arg: AstNode }
  | { type: 'binary'; op: BinaryOp; left: AstNode; right: AstNode }
  | { type: 'range'; left: AstNode; right: AstNode }
  | { type: 'array'; rows: AstNode[][] }
  | { type: 'call'; name: string; args: AstNode[]; start: number; end: number }
  | { type: 'apply'; target: AstNode; args: AstNode[] };

export type TokenType =
  | 'number' | 'text' | 'boolean' | 'error' | 'ref' | 'name' | 'function' | 'op' | 'punct' | 'bad';

export interface Token {
  type: TokenType;
  text: string;
  start: number;
  end: number;
  /** Only on 'ref' tokens. */
  ref?: RefNode;
}

export class FormulaSyntaxError extends Error {
  readonly position: number;
  constructor(message: string, position: number) {
    super(message);
    this.position = position;
  }
}

const SHEET = /(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!/y;
const CELL = String.raw`(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d*)`;
const NOT_WORD = String.raw`(?![A-Za-z0-9_.(])`;
const REF_PATTERNS = {
  /** A1, A1:B2, A2:B, A2:3 */
  cell: new RegExp(`${CELL}(?::(\\$?)(?:([A-Za-z]{1,3})(?:(\\$?)([1-9]\\d*))?|([1-9]\\d*)))?${NOT_WORD}`, 'y'),
  /** A:B, A:B5 */
  cols: new RegExp(`(\\$?)([A-Za-z]{1,3}):(\\$?)([A-Za-z]{1,3})(?:(\\$?)([1-9]\\d*))?${NOT_WORD}`, 'y'),
  /** 2:3 */
  rows: new RegExp(`(\\$?)([1-9]\\d*):(\\$?)([1-9]\\d*)${NOT_WORD}`, 'y'),
};
const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const WORD = /[\p{L}_\\][\p{L}\p{N}_.]*/uy;
const ERROR = /#(?:DIV\/0!|N\/A|NAME\?|NUM!|REF!|VALUE!|ERROR!|NULL!)/iy;
const OP = /<>|<=|>=|[-+*/^&=<>%:]/y;

const corner = (absCol: string, col: string | undefined, absRow: string, row: string | undefined): RefCorner => ({
  row: row === undefined ? null : Number(row) - 1,
  col: col === undefined ? null : colIndex(col),
  absRow: row !== undefined && absRow === '$',
  absCol: col !== undefined && absCol === '$',
});

const readRef = (text: string, at: number): { a: RefCorner; b?: RefCorner; end: number } | null => {
  const run = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    return pattern.exec(text);
  };
  let result: { a: RefCorner; b?: RefCorner; end: number } | null = null;
  let match = run(REF_PATTERNS.cell);
  if (match) {
    const a = corner(match[1], match[2], match[3], match[4]);
    const end = at + match[0].length;
    if (match[6] !== undefined) {
      result = { a, b: corner(match[5], match[6], match[7] ?? '', match[8]), end };
    } else if (match[9] !== undefined) {
      result = { a, b: corner('', undefined, match[5], match[9]), end };
    } else {
      result = { a, end };
    }
  } else if ((match = run(REF_PATTERNS.cols))) {
    result = {
      a: corner(match[1], match[2], '', undefined),
      b: corner(match[3], match[4], match[5] ?? '', match[6]),
      end: at + match[0].length,
    };
  } else if ((match = run(REF_PATTERNS.rows))) {
    result = {
      a: corner('', undefined, match[1], match[2]),
      b: corner('', undefined, match[3], match[4]),
      end: at + match[0].length,
    };
  }
  if (!result) return null;
  const inside = (c?: RefCorner): boolean => !c || ((c.row ?? 0) < MAX_ROWS && (c.col ?? 0) < MAX_COLS);
  return inside(result.a) && inside(result.b) ? result : null;
};

/**
 * Splits a formula into tokens. It never throws, so the editor can colour a
 * half-typed formula: anything unreadable becomes a 'bad' token.
 */
export const tokenize = (text: string): Token[] => {
  const tokens: Token[] = [];
  let at = text.startsWith('=') ? 1 : 0;
  const push = (type: TokenType, end: number, ref?: RefNode): void => {
    tokens.push({ type, text: text.slice(at, end), start: at, end, ...(ref ? { ref } : {}) });
    at = end;
  };
  const matchAt = (pattern: RegExp, from = at): RegExpExecArray | null => {
    pattern.lastIndex = from;
    return pattern.exec(text);
  };

  while (at < text.length) {
    const char = text[at];
    if (/\s/.test(char)) {
      at += 1;
      continue;
    }
    if (char === '"') {
      let end = at + 1;
      while (end < text.length) {
        if (text[end] !== '"') end += 1;
        else if (text[end + 1] === '"') end += 2;
        else break;
      }
      const closed = end < text.length;
      push(closed ? 'text' : 'bad', closed ? end + 1 : text.length);
      continue;
    }
    if ('(){},;'.includes(char)) {
      push('punct', at + 1);
      continue;
    }

    const sheet = matchAt(SHEET);
    const refAt = sheet ? at + sheet[0].length : at;
    const ref = readRef(text, refAt);
    if (ref) {
      const name = sheet ? (sheet[1]?.replace(/''/g, "'") ?? sheet[2]) : undefined;
      push('ref', ref.end, {
        type: 'ref',
        ...(name === undefined ? {} : { sheet: name }),
        start: at,
        end: ref.end,
        a: ref.a,
        ...(ref.b ? { b: ref.b } : {}),
      });
      continue;
    }
    if (sheet) {
      const lost = matchAt(ERROR, refAt);
      push(lost ? 'error' : 'bad', lost ? refAt + lost[0].length : refAt);
      continue;
    }

    let match = matchAt(ERROR);
    if (match) {
      push('error', at + match[0].length);
      continue;
    }
    match = matchAt(NUMBER);
    if (match) {
      push('number', at + match[0].length);
      continue;
    }
    match = matchAt(WORD);
    if (match) {
      const end = at + match[0].length;
      const isCall = /^\s*\(/.test(text.slice(end, end + 20));
      push(isCall ? 'function' : /^(true|false)$/i.test(match[0]) ? 'boolean' : 'name', end);
      continue;
    }
    match = matchAt(OP);
    if (match) {
      push('op', at + match[0].length);
      continue;
    }
    push('bad', at + 1);
  }
  return tokens;
};

export interface ParsedFormula {
  ast: AstNode;
  /** Every reference in the formula, in text order. */
  refs: RefNode[];
  /** Every bare name: named ranges, and names made by LET and LAMBDA. */
  names: string[];
  /** Upper-case names of the functions called. */
  calls: string[];
}

const BINARY_LEVELS: BinaryOp[][] = [
  ['=', '<>', '<', '<=', '>', '>='],
  ['&'],
  ['+', '-'],
  ['*', '/'],
  ['^'],
];

const MAX_DEPTH = 200;

/** Parses "=…". Throws FormulaSyntaxError with a message meant for the person typing. */
export const parseFormula = (text: string): ParsedFormula => {
  const tokens = tokenize(text);
  const refs: RefNode[] = [];
  const names: string[] = [];
  const calls: string[] = [];
  let index = 0;
  let depth = 0;

  const peek = (): Token | undefined => tokens[index];
  const isNext = (value: string): boolean => {
    const token = tokens[index];
    return token !== undefined && (token.type === 'op' || token.type === 'punct') && token.text === value;
  };
  const take = (value: string): boolean => {
    if (!isNext(value)) return false;
    index += 1;
    return true;
  };
  const fail = (message: string, token = peek()): never => {
    throw new FormulaSyntaxError(message, token?.start ?? text.length);
  };
  const closeBracket = (open: Token): void => {
    if (take(')')) return;
    if (peek()) fail(`"${peek()!.text}" was not expected here. Is a comma or an operator missing?`);
    fail('A closing bracket ")" is missing.', open);
  };

  const parseBinary = (level: number): AstNode => {
    if (level === BINARY_LEVELS.length) return parseUnary();
    let left = parseBinary(level + 1);
    for (;;) {
      const token = peek();
      if (token?.type !== 'op' || !BINARY_LEVELS[level].includes(token.text as BinaryOp)) return left;
      index += 1;
      left = { type: 'binary', op: token.text as BinaryOp, left, right: parseBinary(level + 1) };
    }
  };

  const parseExpression = (): AstNode => {
    depth += 1;
    if (depth > MAX_DEPTH) fail('This formula has too many brackets inside brackets.');
    const node = parseBinary(0);
    depth -= 1;
    return node;
  };

  const parseUnary = (): AstNode => {
    const ops: ('+' | '-')[] = [];
    while (isNext('-') || isNext('+')) ops.push(tokens[index++].text as '+' | '-');
    let node = parsePostfix();
    while (ops.length) node = { type: 'unary', op: ops.pop()!, arg: node };
    return node;
  };

  const parsePostfix = (): AstNode => {
    let node = parseRangeOperator();
    while (take('%')) node = { type: 'unary', op: '%', arg: node };
    return node;
  };

  const parseRangeOperator = (): AstNode => {
    let node = parsePrimary();
    while (take(':')) node = { type: 'range', left: node, right: parsePrimary() };
    return node;
  };

  const parseArguments = (): AstNode[] => {
    const open = tokens[index];
    index += 1;
    const args: AstNode[] = [];
    if (take(')')) return args;
    for (;;) {
      const empty = isNext(',') || isNext(';') || isNext(')');
      args.push(empty ? { type: 'empty' } : parseExpression());
      if (take(',') || take(';')) continue;
      closeBracket(open);
      return args;
    }
  };

  const parseArray = (): AstNode => {
    const rows: AstNode[][] = [[]];
    if (take('}')) return { type: 'array', rows: [] };
    for (;;) {
      rows[rows.length - 1].push(parseExpression());
      if (take(',')) continue;
      if (take(';')) {
        rows.push([]);
        continue;
      }
      if (take('}')) return { type: 'array', rows };
      fail('A closing "}" is missing from this array.');
    }
  };

  const parsePrimary = (): AstNode => {
    const token = peek();
    if (!token) return fail('The formula stops too soon. Something is missing at the end.');
    if (token.type === 'punct' && token.text === '(') {
      index += 1;
      const node = parseExpression();
      closeBracket(token);
      return node;
    }
    index += 1;
    switch (token.type) {
      case 'number':
        return { type: 'number', value: Number(token.text) };
      case 'text':
        return { type: 'text', value: token.text.slice(1, -1).replace(/""/g, '"') };
      case 'boolean':
        return { type: 'boolean', value: token.text.toUpperCase() === 'TRUE' };
      case 'error':
        return { type: 'error', code: token.text.slice(token.text.lastIndexOf('#')).toUpperCase() };
      case 'ref':
        refs.push(token.ref!);
        return token.ref!;
      case 'name':
        names.push(token.text);
        return { type: 'name', name: token.text, start: token.start, end: token.end };
      case 'function': {
        const name = token.text.toUpperCase();
        calls.push(name);
        const args = parseArguments();
        let node: AstNode = { type: 'call', name, args, start: token.start, end: token.end };
        while (isNext('(')) node = { type: 'apply', target: node, args: parseArguments() };
        return node;
      }
      case 'punct':
        if (token.text === '{') return parseArray();
        break;
      case 'bad':
        if (token.text.startsWith('"')) return fail('This text has no closing quotation mark.', token);
        if (/[“”‘’]/.test(token.text)) {
          return fail('This uses curly quotation marks. Formulas need straight ones: "', token);
        }
        break;
    }
    return fail(`"${token.text}" was not expected here.`, token);
  };

  if (!tokens.length) fail('The formula is empty.');
  const ast = parseExpression();
  if (index < tokens.length) {
    fail(
      isNext(')')
        ? 'There is a closing bracket ")" with no opening bracket.'
        : `"${peek()!.text}" was not expected here. Is a comma or an operator missing?`,
    );
  }
  return { ast, refs, names, calls };
};
