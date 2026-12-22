/**
 * Reading what a person typed. "5%", "$1,200", "3/14/2024" and "2:30 PM" are
 * numbers that also suggest a display format. US date order (month first).
 */
import { MONTHS, dateSerial, daysInMonth } from './dates.ts';

export interface ParsedNumber {
  value: number;
  /** Suggested display pattern; absent for a plain number. */
  format?: string;
}

const NUMBER = /^([+-]?)(\$?)([+-]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(e[+-]?\d+)?(%?)$/i;

const parsePlainNumber = (text: string): ParsedNumber | null => {
  const match = NUMBER.exec(text);
  if (!match) return null;
  const [, sign1, dollar, sign2, digits, exponent, percent] = match;
  if (sign1 && sign2) return null;
  if (dollar && (percent || exponent)) return null;
  const negative = sign1 === '-' || sign2 === '-';
  let value = Number(`${digits.replace(/,/g, '')}${exponent ?? ''}`);
  if (!Number.isFinite(value)) return null;
  // Shift the decimal point as text so 5.1% is 0.051 and not 0.051000000000000004.
  if (percent) value = Number(`${digits.replace(/,/g, '')}e${Number(exponent?.slice(1) ?? 0) - 2}`);
  if (negative && value !== 0) value = -value;
  const decimals = digits.includes('.');
  if (dollar) return { value, format: decimals ? '$#,##0.00' : '$#,##0' };
  if (percent) return { value, format: decimals ? '0.00%' : '0%' };
  if (exponent) return { value, format: '0.00E+00' };
  if (digits.includes(',')) return { value, format: decimals ? '#,##0.00' : '#,##0' };
  return { value };
};

const TIME = /^(\d{1,4}):(\d{2})(?::(\d{2})(\.\d+)?)?\s*(am|pm)?$/i;

const parseTime = (text: string): ParsedNumber | null => {
  const match = TIME.exec(text);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0) + Number(match[4] ?? 0);
  if (minutes > 59 || seconds >= 60) return null;
  if (match[5]) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (match[5].toLowerCase() === 'pm' ? 12 : 0);
  }
  const value = (hours * 3600 + minutes * 60 + seconds) / 86_400;
  return { value, format: hours >= 24 ? '[h]:mm:ss' : match[5] || !match[3] ? 'h:mm am/pm' : 'h:mm:ss' };
};

const monthFromName = (name: string): number => {
  const lower = name.toLowerCase().replace(/\.$/, '');
  if (lower.length < 3) return 0;
  return MONTHS.findIndex((month) => month.toLowerCase().startsWith(lower) && (lower.length === 3 || lower.length === month.length || lower === 'sept')) + 1;
};

const fullYear = (text: string): number => {
  const year = Number(text);
  return text.length > 2 ? year : year < 30 ? 2000 + year : 1900 + year;
};

const checkedDate = (year: number, month: number, day: number, format: string): ParsedNumber | null =>
  month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
    ? { value: dateSerial(year, month, day), format }
    : null;

const parseDate = (text: string): ParsedNumber | null => {
  const thisYear = new Date().getFullYear();
  let match = /^(\d{1,2})([/-])(\d{1,2})(?:\2(\d{4}|\d{2}))?$/.exec(text);
  if (match) {
    return checkedDate(match[4] ? fullYear(match[4]) : thisYear, Number(match[1]), Number(match[3]), 'm/d/yyyy');
  }
  match = /^(\d{4})([/-])(\d{1,2})\2(\d{1,2})$/.exec(text);
  if (match) return checkedDate(Number(match[1]), Number(match[3]), Number(match[4]), 'yyyy-mm-dd');
  match = /^([A-Za-z]{3,9}\.?)\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(text);
  if (match) return checkedDate(match[3] ? Number(match[3]) : thisYear, monthFromName(match[1]), Number(match[2]), 'mmm d, yyyy');
  match = /^(\d{1,2})[\s-]([A-Za-z]{3,9})(?:[\s-](\d{4}|\d{2}))?$/.exec(text);
  if (match) return checkedDate(match[3] ? fullYear(match[3]) : thisYear, monthFromName(match[2]), Number(match[1]), 'd-mmm-yyyy');
  return null;
};

/** A number, percentage, amount, date or time written as text; null for anything else. */
export const parseNumberText = (input: string): ParsedNumber | null => {
  const text = input.trim();
  if (text === '' || text.length > 60) return null;
  const direct = parsePlainNumber(text) ?? parseTime(text) ?? parseDate(text);
  if (direct) return direct;
  const both = /^(.+?)[\sT]+(\d{1,2}:.+)$/.exec(text);
  if (!both) return null;
  const date = parseDate(both[1]);
  const time = parseTime(both[2].trim());
  return date && time && time.value < 1
    ? { value: date.value + time.value, format: 'm/d/yyyy h:mm:ss' }
    : null;
};

export interface ParsedInput {
  /** Formula text, starting with "=". */
  f?: string;
  v?: number | string | boolean;
  format?: string;
}

/** What a cell holds after a person types `text` and presses Enter; null clears it. */
export const parseInput = (text: string): ParsedInput | null => {
  if (text === '') return null;
  if (text.startsWith("'")) return { v: text.slice(1) };
  const trimmed = text.trim();
  if (trimmed.startsWith('=') && trimmed.length > 1) return { f: trimmed };
  if (/^true$/i.test(trimmed)) return { v: true };
  if (/^false$/i.test(trimmed)) return { v: false };
  const number = parseNumberText(trimmed);
  if (number) return { v: number.value, ...(number.format ? { format: number.format } : {}) };
  // Sheets also starts a formula from "+B2*2".
  if (/^\+[^+\s]/.test(trimmed)) return { f: `=${trimmed}` };
  return { v: text };
};
