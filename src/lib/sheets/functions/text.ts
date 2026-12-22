import { parseNumberText } from '../parseInput.ts';
import { formatNumber, formatTextValue } from '../numberFormat.ts';
import { array, errors, isError, toNumber, toText } from '../values.ts';
import type { Scalar, Value } from '../values.ts';
import { allValues, joinText } from './helpers.ts';
import { category } from './registry.ts';

const fn = category('Text');

fn('CONCAT', 'value1 t First value | value2 t Second value', 'Joins two values as text, the same as &.', 'CONCAT("run ", 3)', (_ctx, a: string, b: string) => a + b);
fn('CONCATENATE', 'string1 a A value or range | string2?* a More values or ranges', 'Joins values as text.', 'CONCATENATE("T = ", B2, " s")', (ctx, ...args: Value[]) => joinText(allValues(ctx, args), ''));
fn('JOIN', 'delimiter t Goes between the values | value_or_array1 a A value or range | value_or_array2?* a More values or ranges', 'Joins values as text with something between them.', 'JOIN(", ", A2:A6)',
  (ctx, delimiter: string, ...args: Value[]) => joinText(allValues(ctx, args), delimiter));
fn('TEXTJOIN', 'delimiter t Goes between the values | ignore_empty b TRUE to skip empty cells | text1 a A value or range | text2?* a More values or ranges', 'Joins values as text, with a choice about empty cells.', 'TEXTJOIN(", ", TRUE, A2:A20)',
  (ctx, delimiter: string, ignoreEmpty: boolean, ...args: Value[]) =>
    joinText(allValues(ctx, args).filter((value) => !ignoreEmpty || (value !== null && value !== '')), delimiter));

fn('SPLIT', 'text t The text to split | delimiter t The characters to split at | split_by_each? b FALSE to split only at the whole delimiter | remove_empty_text? b FALSE to keep empty pieces',
  'Splits text into separate cells. Pieces that look like numbers become numbers.', 'SPLIT("0.1,0.2,0.3", ",")', (_ctx, text: string, delimiter: string, each = true, removeEmpty = true) => {
    if (delimiter === '') throw errors.value('The delimiter cannot be empty.');
    const separators = each ? [...delimiter] : [delimiter];
    const source = separators.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const pieces = text.split(new RegExp(source, 'u')).filter((piece) => !removeEmpty || piece !== '');
    if (!pieces.length) throw errors.value('There is nothing to split.');
    return array(1, pieces.length, pieces.map((piece): Scalar => (piece === '' ? null : (parseNumberText(piece)?.value ?? piece))));
  });

const count = (n: number): number => {
  if (n < 0) throw errors.value('The number of characters cannot be negative.');
  return Math.trunc(n);
};
fn('LEFT', 'string t The text | number_of_characters? n How many; 1 if left out', 'Characters from the start of a text.', 'LEFT("12.5 cm", 4)', (_ctx, text: string, n = 1) => text.slice(0, count(n)));
fn('RIGHT', 'string t The text | number_of_characters? n How many; 1 if left out', 'Characters from the end of a text.', 'RIGHT("12.5 cm", 2)', (_ctx, text: string, n = 1) => text.slice(Math.max(0, text.length - count(n))));
fn('MID', 'string t The text | starting_at n First character, counting from 1 | extract_length n How many characters', 'Characters from the middle of a text.', 'MID("run-07", 5, 2)', (_ctx, text: string, start: number, length: number) => {
  if (start < 1) throw errors.num('The starting position counts from 1.');
  return text.slice(Math.trunc(start) - 1, Math.trunc(start) - 1 + count(length));
});
fn('LEN', 'text t The text', 'How many characters a text has.', 'LEN(A2)', (_ctx, text: string) => text.length);

const find = (name: string, needle: string, text: string, start: number): number => {
  const from = Math.trunc(start) - 1;
  const at = from < 0 ? -1 : text.indexOf(needle, from);
  if (at < 0) throw errors.value(`${name} did not find "${needle}" in "${text}".`);
  return at + 1;
};
const FIND = 'search_for t The text to look for | text_to_search t Where to look | starting_at? n Character to start from; 1 if left out';
fn('FIND', FIND, 'The position of one text inside another. Capitals matter.', 'FIND("m", "12 m")', (_ctx, needle: string, text: string, start = 1) => find('FIND', needle, text, start));
fn('SEARCH', FIND, 'The position of one text inside another. Capitals do not matter.', 'SEARCH("M", "12 m")', (_ctx, needle: string, text: string, start = 1) => find('SEARCH', needle.toLowerCase(), text.toLowerCase(), start));
fn('SUBSTITUTE', 'text_to_search t The text | search_for t What to replace | replace_with t The new text | occurrence_number? n Which one to replace; all of them if left out', 'Replaces text with other text.', 'SUBSTITUTE("12.5 cm", " cm", "")',
  (_ctx, text: string, from: string, to: string, occurrence?: number) => {
    if (from === '') return text;
    const pieces = text.split(from);
    if (occurrence === undefined) return pieces.join(to);
    const n = Math.trunc(occurrence);
    if (n < 1) throw errors.value('The occurrence number counts from 1.');
    return n < pieces.length ? pieces.slice(0, n).join(from) + to + pieces.slice(n).join(from) : text;
  });
fn('REPLACE', 'text t The text | position n First character to replace, counting from 1 | length n How many characters to replace | new_text t The new text', 'Replaces characters by their position.', 'REPLACE("run-07", 1, 3, "trial")',
  (_ctx, text: string, position: number, length: number, replacement: string) => {
    if (position < 1) throw errors.value('The position counts from 1.');
    const start = Math.trunc(position) - 1;
    return text.slice(0, start) + replacement + text.slice(start + count(length));
  });
fn('TRIM', 'text t The text', 'Removes spaces at the ends and repeated spaces inside.', 'TRIM("  2.5  ")', (_ctx, text: string) => text.replace(/ +/g, ' ').replace(/^ | $/g, ''));
fn('UPPER', 'text t The text', 'Capital letters.', 'UPPER("run")', (_ctx, text: string) => text.toUpperCase());
fn('LOWER', 'text t The text', 'Small letters.', 'LOWER("RUN")', (_ctx, text: string) => text.toLowerCase());
fn('PROPER', 'text t The text', 'Starts each word with a capital.', 'PROPER("simple pendulum")', (_ctx, text: string) =>
  text.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase()));
fn('TEXT', 'number s The number or date | format t A pattern such as "0.00" or "0.00E+00"', 'Turns a number into text with a chosen format. The result is text, so do not calculate with it.', 'TEXT(9.80665, "0.00")', (_ctx, value: Scalar, format: string) => {
  const number = typeof value === 'string' ? parseNumberText(value)?.value : value === null ? 0 : value;
  if (typeof number === 'number') return formatNumber(number, format);
  return typeof value === 'string' ? formatTextValue(value, format) : toText(value);
});
fn('VALUE', 'text s Text that looks like a number', 'Turns text into a number.', 'VALUE("12.5")', (_ctx, value: Scalar) => {
  if (typeof value === 'boolean') throw errors.value('TRUE and FALSE cannot be read as numbers by VALUE.');
  return toNumber(value);
});
fn('EXACT', 'string1 t First text | string2 t Second text', 'Whether two texts are the same, capitals included.', 'EXACT("Run", "run")', (_ctx, a: string, b: string) => a === b);
fn('REPT', 'text_to_repeat t The text | number_of_repetitions n How many times', 'Repeats a text.', 'REPT("*", 5)', (_ctx, text: string, n: number) => {
  if (text.length * count(n) > 50_000) throw errors.value('The result would be longer than 50,000 characters.');
  return text.repeat(count(n));
});
fn('CHAR', 'table_number n A Unicode number', 'The character with a given number.', 'CHAR(177)', (_ctx, n: number) => {
  const code = Math.trunc(n);
  if (code < 1 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) throw errors.num(`There is no character ${code}.`);
  return String.fromCodePoint(code);
});
fn('CODE', 'string t The text', 'The Unicode number of the first character.', 'CODE("±")', (_ctx, text: string) => {
  if (text === '') throw errors.value('There is no first character in empty text.');
  return text.codePointAt(0)!;
});

const regex = (source: string, flags = ''): RegExp => {
  const insensitive = source.startsWith('(?i)');
  const body = (insensitive ? source.slice(4) : source).replace(/\(\?P</g, '(?<');
  try {
    return new RegExp(body, `${flags}${insensitive ? 'i' : ''}u`);
  } catch {
    try {
      // Without "u", JavaScript accepts needless escapes such as "\-", as Sheets does.
      return new RegExp(body, `${flags}${insensitive ? 'i' : ''}`);
    } catch {
      throw errors.ref(`"${source}" is not a valid regular expression.`);
    }
  }
};
const textOnly = (name: string, value: Scalar): string => {
  if (isError(value)) throw value;
  if (typeof value === 'number' || typeof value === 'boolean') throw errors.value(`${name} works on text, but this is a ${typeof value === 'number' ? 'number' : 'TRUE or FALSE value'}. Use TEXT( ) or &"" to turn it into text first.`);
  return value ?? '';
};
fn('REGEXMATCH', 'text s The text | regular_expression t The pattern', 'Whether a text contains a pattern.', 'REGEXMATCH(A2, "^run")', (_ctx, text: Scalar, pattern: string) => regex(pattern).test(textOnly('REGEXMATCH', text)));
fn('REGEXEXTRACT', 'text s The text | regular_expression t The pattern; brackets mark the part to keep', 'The first part of a text that matches a pattern.', 'REGEXEXTRACT("12.5 cm", "[0-9.]+")', (_ctx, text: Scalar, pattern: string) => {
  const match = regex(pattern).exec(textOnly('REGEXEXTRACT', text));
  if (!match) throw errors.na('The text does not contain this pattern.');
  if (match.length < 3) return match[1] ?? (match.length === 2 ? '' : match[0]);
  return array(1, match.length - 1, match.slice(1).map((part) => part ?? ''));
});
fn('REGEXREPLACE', 'text s The text | regular_expression t The pattern | replacement t The new text; $1 stands for the first bracketed part', 'Replaces every part of a text that matches a pattern.', 'REGEXREPLACE("12.5 cm", "[^0-9.]", "")',
  (_ctx, text: Scalar, pattern: string, replacement: string) =>
    textOnly('REGEXREPLACE', text).replace(regex(pattern, 'g'), (...groups) => {
      const parts = groups.slice(0, groups.findIndex((part) => typeof part === 'number')) as (string | undefined)[];
      return replacement.replace(/[$\\](\d)/g, (_, digit: string) => parts[Number(digit)] ?? '');
    }));

