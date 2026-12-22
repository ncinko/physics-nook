/** Tests on a cell's value, shared by filters, input rules and conditional formats. */
import { parseNumberText } from './parseInput.ts';
import { isError } from './values.ts';
import type { Scalar } from './values.ts';

export const CONDITIONS = [
  { id: 'empty', label: 'Is empty', inputs: 0 },
  { id: 'notEmpty', label: 'Is not empty', inputs: 0 },
  { id: 'textContains', label: 'Text contains', inputs: 1 },
  { id: 'textNotContains', label: 'Text does not contain', inputs: 1 },
  { id: 'textStarts', label: 'Text starts with', inputs: 1 },
  { id: 'textEnds', label: 'Text ends with', inputs: 1 },
  { id: 'textIs', label: 'Text is exactly', inputs: 1 },
  { id: 'greater', label: 'Greater than', inputs: 1 },
  { id: 'greaterEqual', label: 'Greater than or equal to', inputs: 1 },
  { id: 'less', label: 'Less than', inputs: 1 },
  { id: 'lessEqual', label: 'Less than or equal to', inputs: 1 },
  { id: 'equal', label: 'Is equal to', inputs: 1 },
  { id: 'notEqual', label: 'Is not equal to', inputs: 1 },
  { id: 'between', label: 'Is between', inputs: 2 },
  { id: 'notBetween', label: 'Is not between', inputs: 2 },
  { id: 'custom', label: 'Custom formula is', inputs: 1 },
] as const satisfies readonly { id: string; label: string; inputs: 0 | 1 | 2 }[];

export type ConditionKind = (typeof CONDITIONS)[number]['id'];

export interface Condition {
  kind: ConditionKind;
  /** As typed: a number, a date, text, or a formula starting with "=". */
  values: string[];
}

export const conditionInputs = (kind: ConditionKind): number => CONDITIONS.find(({ id }) => id === kind)!.inputs;

export const describeCondition = ({ kind, values }: Condition): string => {
  const { label, inputs } = CONDITIONS.find(({ id }) => id === kind)!;
  return inputs === 0 ? label : inputs === 1 ? `${label} ${values[0]}` : `${label} ${values[0]} and ${values[1]}`;
};

/** What stops a condition from being used, in words, or null. */
export const conditionProblem = ({ kind, values }: Condition): string | null => {
  const inputs = conditionInputs(kind);
  const given = values.slice(0, inputs).map((value) => value.trim());
  if (given.length < inputs || given.includes('')) return 'Enter a value.';
  if (kind === 'custom') return given[0].startsWith('=') ? null : 'A custom formula starts with =.';
  const numeric = !kind.startsWith('text') && kind !== 'equal' && kind !== 'notEqual';
  return numeric && given.some((value) => !value.startsWith('=') && !parseNumberText(value)) ? 'Enter a number or a date.' : null;
};

/** The value typed into a condition: a number when it reads as one, otherwise text. */
export const conditionValue = (text: string): Scalar => parseNumberText(text)?.value ?? text;

/**
 * Whether a value meets a condition. `read` turns what was typed into a value,
 * so callers can work out formulas. `custom` conditions read a single value.
 */
export const meets = (condition: Condition, value: Scalar, shown: string, read: (text: string) => Scalar = conditionValue): boolean => {
  const { kind, values } = condition;
  if (kind === 'empty') return value === null || value === '';
  if (kind === 'notEmpty') return value !== null && value !== '';
  if (kind === 'custom') {
    const result = read(values[0]);
    return result === true || (typeof result === 'number' && result !== 0);
  }
  const given = values.map(read);
  if (given.some(isError)) return false;
  if (kind.startsWith('text')) {
    const text = shown.toLowerCase();
    const part = (given[0] === null ? '' : values[0].startsWith('=') ? String(given[0]) : values[0]).toLowerCase();
    switch (kind) {
      case 'textContains': return text.includes(part);
      case 'textNotContains': return !text.includes(part);
      case 'textStarts': return text.startsWith(part);
      case 'textEnds': return text.endsWith(part);
      default: return text === part;
    }
  }
  if (isError(value) || value === null) return false;
  const [a, b] = given;
  if (kind === 'equal' || kind === 'notEqual') {
    const same = typeof value === 'number' && typeof a === 'number' ? value === a : String(value).toLowerCase() === String(a).toLowerCase();
    return same === (kind === 'equal');
  }
  if (typeof value !== 'number' || typeof a !== 'number') return false;
  switch (kind) {
    case 'greater': return value > a;
    case 'greaterEqual': return value >= a;
    case 'less': return value < a;
    case 'lessEqual': return value <= a;
    default: {
      if (typeof b !== 'number') return false;
      const inside = value >= Math.min(a, b) && value <= Math.max(a, b);
      return inside === (kind === 'between');
    }
  }
};
