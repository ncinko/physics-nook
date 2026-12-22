/** Help while a formula is being typed. Works on text that is not finished yet. */
import { functions, paramAt } from './functions/index.ts';
import type { FunctionDef } from './functions/index.ts';
import { tokenize } from './parser.ts';
import type { RefNode, Token } from './parser.ts';
import { refText } from './rewrite.ts';

export const isFormula = (text: string): boolean => text.startsWith('=');

/** The function whose brackets the caret is in, and which argument it is on. */
export const callAt = (text: string, caret: number): { def: FunctionDef; argument: number } | null => {
  if (!isFormula(text)) return null;
  const stack: { name: string | null; argument: number }[] = [];
  let previous: Token | undefined;
  for (const token of tokenize(text)) {
    if (token.end > caret) break;
    if (token.type === 'punct') {
      if (token.text === '(') stack.push({ name: previous?.type === 'function' ? previous.text.toUpperCase() : null, argument: 0 });
      else if (token.text === '{') stack.push({ name: null, argument: 0 });
      else if (token.text === ')' || token.text === '}') stack.pop();
      else if (stack.length) stack[stack.length - 1].argument += 1;
    }
    previous = token;
  }
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const def = stack[i].name === null ? undefined : functions.get(stack[i].name!);
    if (def) return { def, argument: stack[i].argument };
  }
  return null;
};

/** Which entry of `def.params` an argument number belongs to, or -1 when there are too many. */
export const paramIndex = (def: FunctionDef, argument: number): number => {
  if (argument < def.params.length) return argument;
  return def.repeat ? def.params.indexOf(paramAt(def, argument)) : -1;
};

export interface Suggestion {
  name: string;
  kind: 'function' | 'name';
  description: string;
}

export interface Suggestions {
  /** The part of the text a choice replaces. */
  start: number;
  end: number;
  items: Suggestion[];
}

/** Functions and named ranges that start with the word at the caret. */
export const suggestAt = (text: string, caret: number, names: readonly string[]): Suggestions | null => {
  if (!isFormula(text)) return null;
  const token = tokenize(text).find((t) => t.start < caret && t.end >= caret);
  if (!token || token.end !== caret || !/^[A-Za-z_][\w.]*$/.test(token.text) || token.type === 'bad') return null;
  const typed = token.text.toUpperCase();
  const items: Suggestion[] = [
    ...names.filter((name) => name.toUpperCase().startsWith(typed)).map((name) => ({ name, kind: 'name' as const, description: 'Named range' })),
    ...[...functions.values()]
      .filter((def) => def.name.startsWith(typed))
      .sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))
      .map((def) => ({ name: def.name, kind: 'function' as const, description: def.description })),
  ];
  // "A1" and "TRUE" are complete as they are.
  if (token.type === 'ref' && !items.length) return null;
  return items.length ? { start: token.start, end: token.end, items: items.slice(0, 8) } : null;
};

export const applySuggestion = (text: string, at: Suggestions, item: Suggestion): { text: string; caret: number } => {
  const after = text.slice(at.end);
  const open = item.kind === 'function' && !/^\s*\(/.test(after) ? '(' : '';
  return { text: text.slice(0, at.start) + item.name + open + after, caret: at.start + item.name.length + (item.kind === 'function' ? 1 : 0) };
};

/** Whether clicking a cell now would add a reference: after an operator, a comma or an open bracket. */
export const canInsertRef = (text: string, caret: number): boolean => {
  if (!isFormula(text) || caret < 1) return false;
  const tokens = tokenize(text);
  if (tokens.some((token) => token.start < caret && token.end > caret)) return false;
  const before = tokens.filter((token) => token.end <= caret).at(-1);
  const after = tokens.find((token) => token.start >= caret);
  if (after && !(after.type === 'op' || (after.type === 'punct' && !'({'.includes(after.text)))) return false;
  if (!before) return true;
  return (before.type === 'op' && before.text !== '%') || (before.type === 'punct' && !')}'.includes(before.text));
};

/** F4: A1, $A$1, A$1, $A1 and back again. */
export const cycleAbsolute = (text: string, caret: number): { text: string; caret: number } | null => {
  if (!isFormula(text)) return null;
  const token = tokenize(text).find((t) => t.ref && t.start <= caret && t.end >= caret);
  if (!token?.ref) return null;
  const { a, b, sheet } = token.ref;
  const turn = (row: boolean, col: boolean): [boolean, boolean] => (row && col ? [true, false] : row ? [false, true] : col ? [false, false] : [true, true]);
  // A:A has no row part and 2:2 no column part: just switch the one there is.
  const [absRow, absCol] = a.col === null ? [!a.absRow, false] : a.row === null ? [false, !a.absCol] : turn(a.absRow, a.absCol);
  const set = <T extends typeof a>(corner: T): T => ({ ...corner, absRow: absRow && corner.row !== null, absCol: absCol && corner.col !== null });
  const next = refText({ sheet, a: set(a), ...(b ? { b: set(b) } : {}) });
  return { text: text.slice(0, token.start) + next + text.slice(token.end), caret: token.start + next.length };
};

export interface Brackets {
  /** Positions of the bracket at the caret and its partner. */
  pair: [number, number] | null;
  /** Positions of brackets with no partner. */
  unmatched: number[];
  /** Closing brackets missing from the end. */
  missing: string;
}

export const checkBrackets = (text: string, caret: number): Brackets => {
  const open: Token[] = [];
  const unmatched: number[] = [];
  let pair: [number, number] | null = null;
  const touches = (token: Token): boolean => token.end === caret || token.start === caret;
  for (const token of isFormula(text) ? tokenize(text) : []) {
    if (token.type !== 'punct') continue;
    if ('({'.includes(token.text)) open.push(token);
    else if (')}'.includes(token.text)) {
      const partner = open.at(-1);
      if (partner && (partner.text === '(') === (token.text === ')')) {
        open.pop();
        if (touches(token) || (!pair && touches(partner))) pair = [partner.start, token.start];
      } else unmatched.push(token.start);
    }
  }
  return {
    pair,
    unmatched: [...unmatched, ...open.map((token) => token.start)],
    missing: unmatched.length ? '' : open.reverse().map((token) => (token.text === '(' ? ')' : '}')).join(''),
  };
};

/** Adds closing brackets left off the end, as Sheets does on Enter. */
export const closeBrackets = (text: string): string => {
  if (!isFormula(text) || tokenize(text).some((token) => token.type === 'bad')) return text;
  return text + checkBrackets(text, 0).missing;
};

export interface ColoredRef {
  ref: RefNode;
  /** Index into the colour list. Repeats of one reference share a colour. */
  color: number;
}

export const coloredRefs = (text: string): ColoredRef[] => {
  if (!isFormula(text)) return [];
  const seen = new Map<string, number>();
  return tokenize(text).flatMap(({ ref }) => {
    if (!ref) return [];
    const key = refText(ref).replace(/\$/g, '').toLowerCase();
    if (!seen.has(key)) seen.set(key, seen.size);
    return [{ ref, color: seen.get(key)! }];
  });
};
