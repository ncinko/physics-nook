import { addMonths, dateParts, dateSerial, daysInMonth } from '../dates.ts';
import { isDatePattern } from '../numberFormat.ts';
import { parseNumberText } from '../parseInput.ts';
import { checkNumber, errors, isArray, isError, isLambda, isRef, toNumber } from '../values.ts';
import type { RefValue, Scalar, Value } from '../values.ts';
import { isMulti, toScalar } from '../evaluate.ts';
import { numbers } from './helpers.ts';
import { category } from './registry.ts';
import { UNIT_KINDS, findUnit } from './units.ts';

const date = category('Date');
const info = category('Info');

date('TODAY', '', 'Today\'s date. It changes every day; press Ctrl+; to type a date that stays.', 'TODAY()', (ctx) => Math.floor(ctx.host.now()), { volatile: true, returns: 'date' });
date('NOW', '', 'The date and time now. It updates whenever the sheet changes.', 'NOW()', (ctx) => ctx.host.now(), { volatile: true, returns: 'datetime' });
date('DATE', 'year n The year | month n The month, 1 to 12 | day n The day', 'Makes a date from its parts.', 'DATE(2024, 3, 14)', (_ctx, year: number, month: number, day: number) => {
  const y = Math.trunc(year);
  if (y < 0 || y > 9999) throw errors.num('The year must be from 0 to 9999.');
  return dateSerial(y < 1900 ? y + 1900 : y, Math.trunc(month), Math.trunc(day));
}, { returns: 'date' });
date('TIME', 'hour n Hours | minute n Minutes | second n Seconds', 'Makes a time of day from its parts.', 'TIME(14, 30, 0)', (_ctx, hour: number, minute: number, second: number) => {
  const total = (Math.trunc(hour) * 3600 + Math.trunc(minute) * 60 + Math.trunc(second)) / 86_400;
  if (total < 0) throw errors.num('A time cannot be negative.');
  return total % 1;
}, { returns: 'time' });

const parseDateText = (text: string): number => {
  const parsed = parseNumberText(text);
  if (!parsed?.format || !isDatePattern(parsed.format)) throw errors.value(`"${text}" cannot be read as a date or time.`);
  return parsed.value;
};
date('DATEVALUE', 'date_string s A date written as text', 'Turns a date written as text into a date number.', 'DATEVALUE("3/14/2024")', (_ctx, value: Scalar) =>
  Math.floor(typeof value === 'number' ? value : parseDateText(String(value ?? ''))));
date('TIMEVALUE', 'time_string s A time written as text', 'Turns a time written as text into a fraction of a day.', 'TIMEVALUE("2:30 PM")', (_ctx, value: Scalar) => {
  const serial = typeof value === 'number' ? value : parseDateText(String(value ?? ''));
  return serial - Math.floor(serial);
});

const part = (name: string, what: string, example: string, pick: (parts: ReturnType<typeof dateParts>) => number): void =>
  date(name, `${name === 'HOUR' || name === 'MINUTE' || name === 'SECOND' ? 'time' : 'date'} n The date or time`, `The ${what}.`, example, (_ctx, serial: number) => {
    if (serial < 0) throw errors.num('A date cannot be negative here.');
    return pick(dateParts(serial));
  });
part('YEAR', 'year of a date', 'YEAR(DATE(2024, 3, 14))', (p) => p.year);
part('MONTH', 'month of a date, 1 to 12', 'MONTH(DATE(2024, 3, 14))', (p) => p.month);
part('DAY', 'day of the month', 'DAY(DATE(2024, 3, 14))', (p) => p.day);
part('HOUR', 'hour of a time, 0 to 23', 'HOUR(TIME(14, 30, 0))', (p) => p.hour);
part('MINUTE', 'minutes of a time', 'MINUTE(TIME(14, 30, 0))', (p) => p.minute);
part('SECOND', 'seconds of a time', 'SECOND(TIME(14, 30, 15))', (p) => p.second);
date('WEEKDAY', 'date n The date | type? n 1 counts Sunday as 1, 2 counts Monday as 1, 3 counts Monday as 0', 'The day of the week as a number.', 'WEEKDAY(DATE(2024, 3, 14))', (_ctx, serial: number, type = 1) => {
  const { weekday } = dateParts(Math.floor(serial));
  if (type === 1) return weekday + 1;
  if (type === 2) return ((weekday + 6) % 7) + 1;
  if (type === 3) return (weekday + 6) % 7;
  throw errors.num('The type must be 1, 2 or 3.');
});
date('DAYS', 'end_date n The later date | start_date n The earlier date', 'How many days there are between two dates.', 'DAYS(B2, A2)', (_ctx, end: number, start: number) => Math.floor(end) - Math.floor(start));
date('EDATE', 'start_date n The date | months n Months to add', 'The same day a number of months later.', 'EDATE(A2, 6)', (_ctx, start: number, months: number) => addMonths(start, Math.trunc(months)), { returns: 'date' });
date('EOMONTH', 'start_date n The date | months n Months to add', 'The last day of a month.', 'EOMONTH(A2, 0)', (_ctx, start: number, months: number) => {
  const { year, month } = dateParts(addMonths(start, Math.trunc(months)));
  return dateSerial(year, month, daysInMonth(year, month));
}, { returns: 'date' });
date('DATEDIF', 'start_date n The earlier date | end_date n The later date | unit t "Y" years, "M" months, "D" days, "MD" days beyond whole months, "YM" months beyond whole years, "YD" days beyond whole years', 'The time between two dates in whole years, months or days.', 'DATEDIF(A2, B2, "D")',
  (_ctx, startArg: number, endArg: number, unit: string) => {
    const start = Math.floor(startArg);
    const end = Math.floor(endArg);
    if (start > end) throw errors.num('The start date is after the end date.');
    const a = dateParts(start);
    const b = dateParts(end);
    const months = (b.year - a.year) * 12 + b.month - a.month - (b.day < a.day ? 1 : 0);
    switch (unit.toUpperCase()) {
      case 'Y': return Math.floor(months / 12);
      case 'M': return months;
      case 'D': return end - start;
      case 'MD': return end - addMonths(start, months);
      case 'YM': return months % 12;
      case 'YD': return end - addMonths(start, Math.floor(months / 12) * 12);
      default: throw errors.num('The unit must be "Y", "M", "D", "MD", "YM" or "YD".');
    }
  });
date('NETWORKDAYS', 'start_date n The first day | end_date n The last day | holidays? a Dates to leave out', 'How many weekdays there are from one date to another, counting both.', 'NETWORKDAYS(A2, B2)', (ctx, startArg: number, endArg: number, holidays?: Value) => {
  const start = Math.floor(Math.min(startArg, endArg));
  const end = Math.floor(Math.max(startArg, endArg));
  const isWeekday = (day: number): boolean => ![0, 6].includes(dateParts(day).weekday);
  const total = end - start + 1;
  let count = Math.floor(total / 7) * 5;
  for (let day = end - (total % 7) + 1; day <= end; day += 1) if (isWeekday(day)) count += 1;
  const off = new Set(numbers(ctx, [holidays]).map(Math.floor));
  for (const day of off) if (day >= start && day <= end && isWeekday(day)) count -= 1;
  return startArg <= endArg ? count : -count;
});

const test = (name: string, description: string, example: string, check: (value: Scalar) => boolean): void =>
  info(name, 'value v The value to test', description, example, (_ctx, value: Scalar) => check(value));
test('ISNUMBER', 'Whether a value is a number. A number stored as text gives FALSE.', 'ISNUMBER(B2)', (value) => typeof value === 'number');
test('ISTEXT', 'Whether a value is text.', 'ISTEXT(B2)', (value) => typeof value === 'string');
test('ISLOGICAL', 'Whether a value is TRUE or FALSE.', 'ISLOGICAL(B2)', (value) => typeof value === 'boolean');
test('ISBLANK', 'Whether a cell is empty.', 'ISBLANK(B2)', (value) => value === null);
test('ISERROR', 'Whether a value is an error.', 'ISERROR(B2)', isError);
test('ISNA', 'Whether a value is the error #N/A.', 'ISNA(B2)', (value) => isError(value) && value.code === '#N/A');
info('ISFORMULA', 'cell r The cell to test', 'Whether a cell holds a formula.', 'ISFORMULA(B2)', (ctx, ref: RefValue) => ctx.host.formulaAt(ref.sheetId, ref.r1, ref.c1) !== null);
info('N', 'value s The value', 'Turns a value into a number. Text becomes 0.', 'N(TRUE)', (_ctx, value: Scalar) => (typeof value === 'string' ? 0 : toNumber(value)));
info('TYPE', 'value A The value', 'The kind of value: 1 number, 2 text, 4 TRUE or FALSE, 16 error, 64 array.', 'TYPE(B2)', (ctx, value: Value) => {
  if (isArray(value) || (isRef(value) && isMulti(value))) return 64;
  if (isLambda(value)) return 128;
  const single = toScalar(ctx, value);
  return isError(single) ? 16 : typeof single === 'string' ? 2 : typeof single === 'boolean' ? 4 : 1;
});
const ERROR_NUMBERS: Record<string, number> = { '#DIV/0!': 2, '#VALUE!': 3, '#REF!': 4, '#NAME?': 5, '#NUM!': 6, '#N/A': 7 };
info('ERROR.TYPE', 'reference v The cell with an error', 'A number for the kind of error.', 'ERROR.TYPE(B2)', (_ctx, value: Scalar) => {
  if (!isError(value)) throw errors.na('This value is not an error.');
  return ERROR_NUMBERS[value.code] ?? 8;
});
info('CONVERT', 'value n The number | start_unit t The unit it is in, such as "cm" | end_unit t The unit you want, such as "m"', 'Changes a number from one unit to another. Capitals matter in unit names.', 'CONVERT(12.5, "cm", "m")', (_ctx, value: number, from: string, to: string) => {
  const a = findUnit(from);
  const b = findUnit(to);
  for (const [name, unit] of [[from, a], [to, b]] as const) if (!unit) throw errors.na(`"${name}" is not a unit CONVERT knows.`);
  if (a!.kind !== b!.kind) throw errors.na(`"${from}" measures ${UNIT_KINDS[a!.kind]}, but "${to}" measures ${UNIT_KINDS[b!.kind]}.`);
  if (from === to) return value;
  const base = (value + a!.offset) * a!.factor;
  return checkNumber(Number((base / b!.factor - b!.offset).toPrecision(15)));
});

