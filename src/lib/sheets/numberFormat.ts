/**
 * Number format patterns ("0.00", "#,##0", "0.00E+00", "m/d/yyyy"). Formatting
 * only changes what is shown: the stored value keeps every digit.
 */
import { MONTHS, WEEKDAYS, dateParts } from './dates.ts';
import { roundTo } from './numeric.ts';

type Part =
  | { type: 'literal'; text: string }
  | { type: 'digit'; text: '0' | '#' | '?' }
  | { type: 'point' }
  | { type: 'comma' }
  | { type: 'percent' }
  | { type: 'exponent'; plus: boolean; digits: number }
  | { type: 'date'; code: string }
  | { type: 'elapsed'; code: string }
  | { type: 'text' }
  | { type: 'general' };

const readSection = (section: string): Part[] => {
  const parts: Part[] = [];
  let at = 0;
  while (at < section.length) {
    const rest = section.slice(at);
    let match: RegExpExecArray | null;
    if ((match = /^"([^"]*)"?/.exec(rest))) parts.push({ type: 'literal', text: match[1] });
    else if ((match = /^\\([\s\S])/.exec(rest))) parts.push({ type: 'literal', text: match[1] });
    else if ((match = /^_[\s\S]/.exec(rest))) parts.push({ type: 'literal', text: ' ' });
    else if ((match = /^\*[\s\S]?/.exec(rest))) { /* Fill characters need a cell width; skip. */ }
    else if ((match = /^general/i.exec(rest))) parts.push({ type: 'general' });
    else if ((match = /^\[(h+|m+|s+)\]/i.exec(rest))) parts.push({ type: 'elapsed', code: match[1].toLowerCase() });
    else if ((match = /^\[\$([^\]-]*)[^\]]*\]/.exec(rest))) parts.push({ type: 'literal', text: match[1] });
    else if ((match = /^\[[^\]]*\]/.exec(rest))) { /* Colours: see formatColor. */ }
    else if ((match = /^e([+-])(0+)/i.exec(rest))) parts.push({ type: 'exponent', plus: match[1] === '+', digits: match[2].length });
    else if ((match = /^(am\/pm|a\/p)/i.exec(rest))) parts.push({ type: 'date', code: match[1].toLowerCase() });
    else if ((match = /^(y+|m+|d+|h+)/i.exec(rest))) parts.push({ type: 'date', code: match[1].toLowerCase() });
    else if ((match = /^s+(\.0+)?/i.exec(rest))) parts.push({ type: 'date', code: match[0].toLowerCase() });
    else if ((match = /^[0#?]/.exec(rest))) parts.push({ type: 'digit', text: match[0] as '0' });
    else if ((match = /^\./.exec(rest))) parts.push({ type: 'point' });
    else if ((match = /^,/.exec(rest))) parts.push({ type: 'comma' });
    else if ((match = /^%/.exec(rest))) parts.push({ type: 'percent' });
    else if ((match = /^@/.exec(rest))) parts.push({ type: 'text' });
    else {
      match = /^[\s\S]/u.exec(rest)!;
      parts.push({ type: 'literal', text: match[0] });
    }
    at += match[0].length;
  }
  return parts;
};

const COLORS: Record<string, string> = {
  black: '#000000', blue: '#0000ff', cyan: '#00ffff', green: '#00ff00', magenta: '#ff00ff', red: '#ff0000', white: '#ffffff', yellow: '#ffff00',
};

/** The colour a pattern gives a number, as in "0.00;[Red]-0.00". */
export const formatColor = (value: number, pattern: string): string | undefined => {
  if (!pattern.includes('[')) return undefined;
  const sections = splitSections(pattern);
  const section = value < 0 && sections.length > 1 ? sections[1] : value === 0 && sections.length > 2 ? sections[2] : sections[0];
  return COLORS[/\[([a-z]+)\]/i.exec(section)?.[1].toLowerCase() ?? ''];
};

const splitSections = (pattern: string): string[] => {
  const sections = [''];
  let quoted = false;
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === '\\' && !quoted) {
      sections[sections.length - 1] += char + (pattern[i + 1] ?? '');
      i += 1;
      continue;
    }
    if (char === '"') quoted = !quoted;
    if (char === ';' && !quoted) sections.push('');
    else sections[sections.length - 1] += char;
  }
  return sections;
};

const patternCache = new Map<string, Part[][]>();
const readPattern = (pattern: string): Part[][] => {
  let sections = patternCache.get(pattern);
  if (!sections) {
    sections = splitSections(pattern).map(readSection);
    if (patternCache.size > 500) patternCache.clear();
    patternCache.set(pattern, sections);
  }
  return sections;
};

/** Digits of a non-negative number at a fixed number of places, without an exponent. */
const fixed = (value: number, places: number): string => {
  const text = roundTo(value, places).toFixed(Math.min(places, 100));
  return text.includes('e') ? BigInt(Math.round(value)).toString() : text;
};

const formatDate = (serial: number, parts: Part[]): string => {
  const fractionDigits = Math.max(0, ...parts.map((part) => (part.type === 'date' ? (part.code.split('.')[1]?.length ?? 0) : 0)));
  const unit = 86_400 * 10 ** Math.min(3, fractionDigits);
  const rounded = Math.round(serial * unit) / unit;
  const date = dateParts(rounded);
  const twelveHour = parts.some((part) => part.type === 'date' && /^a/.test(part.code));
  /** "m" means minutes right after hours or right before seconds. */
  const isMinute = (index: number): boolean => {
    const neighbour = (step: number): Part | undefined => {
      let i = index + step;
      while (parts[i] && (parts[i].type === 'literal' || (parts[i].type === 'date' && /^a/.test((parts[i] as { code: string }).code)))) i += step;
      return parts[i];
    };
    const before = neighbour(-1);
    const after = neighbour(1);
    return (
      ((before?.type === 'date' || before?.type === 'elapsed') && before.code[0] === 'h') ||
      ((after?.type === 'date' || after?.type === 'elapsed') && after.code[0] === 's')
    );
  };
  const pad = (value: number, length: number): string => String(value).padStart(length, '0');
  return parts
    .map((part, index) => {
      if (part.type === 'literal') return part.text;
      if (part.type === 'elapsed') {
        const per = part.code[0] === 'h' ? 24 : part.code[0] === 'm' ? 1440 : 86_400;
        return pad(Math.floor(rounded * per + 1e-6), part.code.length);
      }
      if (part.type !== 'date') return part.type === 'point' ? '.' : part.type === 'comma' ? ',' : '';
      const { code } = part;
      const length = Math.min(code.length, 2);
      switch (code[0]) {
        case 'y':
          return code.length <= 2 ? pad(date.year % 100, 2) : String(date.year);
        case 'm':
          if (code.length <= 2) return pad(isMinute(index) ? date.minute : date.month, length);
          if (code.length === 3) return MONTHS[date.month - 1].slice(0, 3);
          return code.length === 5 ? MONTHS[date.month - 1][0] : MONTHS[date.month - 1];
        case 'd':
          if (code.length <= 2) return pad(date.day, length);
          return code.length === 3 ? WEEKDAYS[date.weekday].slice(0, 3) : WEEKDAYS[date.weekday];
        case 'h':
          return pad(twelveHour ? date.hour % 12 || 12 : date.hour, length);
        case 's': {
          const [whole, fraction] = code.split('.');
          const digits = fraction ? `.${pad(date.ms, 3).padEnd(fraction.length, '0').slice(0, fraction.length)}` : '';
          return pad(date.second, Math.min(whole.length, 2)) + digits;
        }
        default:
          return code === 'a/p' ? (date.hour < 12 ? 'A' : 'P') : date.hour < 12 ? 'AM' : 'PM';
      }
    })
    .join('');
};

const formatDigits = (magnitude: number, parts: Part[]): string => {
  const isDigit = (part: Part): boolean => part.type === 'digit';
  const exponentAt = parts.findIndex((part) => part.type === 'exponent');
  const mantissa = exponentAt < 0 ? parts : parts.slice(0, exponentAt);
  const pointAt = mantissa.findIndex((part) => part.type === 'point');
  const wholeEnd = pointAt < 0 ? mantissa.length : pointAt;
  const wholeCount = mantissa.slice(0, wholeEnd).filter(isDigit).length;
  const places = mantissa.slice(wholeEnd).filter(isDigit).length;

  let value = magnitude;
  for (const part of parts) if (part.type === 'percent') value = Number(`${value}e2`) || value * 100;

  const lastDigit = mantissa.findLastIndex(isDigit);
  let grouped = false;
  mantissa.forEach((part, i) => {
    if (part.type !== 'comma') return;
    if (i > lastDigit || i === wholeEnd - 1) value /= 1000;
    else if (i < wholeEnd) grouped = true;
  });

  let exponent = 0;
  if (exponentAt >= 0 && value !== 0) {
    const step = Math.max(1, wholeCount);
    const power = (x: number): number => Number(x.toExponential(14).split('e')[1]);
    const scaleBy = (e: number): number => Number(`${value}e${-e}`) || value / 10 ** e;
    const pick = (e: number): number =>
      mantissa.some((part) => part.type === 'digit' && part.text === '#') && step > 1
        ? Math.floor(e / step) * step
        : e - (step - 1);
    exponent = pick(power(value));
    // Rounding can carry into a new power of ten: 9.99 as 0.0E+0 is 1.0E+1.
    const rounded = roundTo(scaleBy(exponent), places);
    if (rounded >= 10 ** step) exponent = pick(power(value) + 1);
    value = scaleBy(exponent);
  }

  const [wholeText, fractionText = ''] = fixed(value, places).split('.');
  const digits = wholeText === '0' ? '' : wholeText;
  const wholePlaceholders = mantissa.slice(0, wholeEnd).filter(isDigit) as { text: string }[];
  const firstZero = wholePlaceholders.findIndex((part) => part.text === '0');
  const minimum = firstZero < 0 ? 0 : wholePlaceholders.length - firstZero;
  const padded = digits.padStart(minimum, '0');

  // Fill placeholders from the right; extra digits go in front of the first one.
  let used = 0;
  let out = '';
  const nextDigit = (): string => {
    const digit = padded[padded.length - 1 - used];
    if (digit === undefined) return '';
    const separator = grouped && used > 0 && used % 3 === 0 ? ',' : '';
    used += 1;
    return digit + separator;
  };
  const firstDigit = mantissa.findIndex(isDigit);
  for (let i = wholeEnd - 1; i >= 0; i -= 1) {
    const part = mantissa[i];
    if (part.type === 'digit') {
      out = nextDigit() + out;
      if (i === firstDigit) while (used < padded.length) out = nextDigit() + out;
    } else if (part.type === 'literal') out = part.text + out;
    else if (part.type === 'percent') out = `%${out}`;
  }
  if (wholeCount === 0 && digits) out += digits;

  if (pointAt >= 0) {
    const placeholders = mantissa.slice(pointAt).filter(isDigit) as { text: string }[];
    let keep = fractionText.length;
    while (keep > 0 && fractionText[keep - 1] === '0' && placeholders[keep - 1]?.text !== '0') keep -= 1;
    out += '.';
    let position = 0;
    for (const part of mantissa.slice(pointAt + 1)) {
      if (part.type === 'digit') {
        if (position < keep) out += fractionText[position];
        position += 1;
      } else if (part.type === 'literal') out += part.text;
      else if (part.type === 'percent') out += '%';
    }
  }

  if (exponentAt >= 0) {
    const spec = parts[exponentAt] as { plus: boolean; digits: number };
    out += `E${exponent < 0 ? '-' : spec.plus ? '+' : ''}${String(Math.abs(exponent)).padStart(spec.digits, '0')}`;
    for (const part of parts.slice(exponentAt + 1)) {
      if (part.type === 'literal') out += part.text;
      else if (part.type === 'percent') out += '%';
    }
  }
  return out;
};

/** The Automatic format: up to about ten significant digits. */
export const formatGeneral = (value: number): string => {
  if (value === 0) return '0';
  const size = Math.abs(value);
  if (size >= 1e15 || size < 1e-6) return formatNumber(value, '0.00E+00');
  const whole = Math.max(1, Math.floor(Math.log10(size)) + 1);
  const text = fixed(size, Math.max(0, size < 1 ? 10 - Math.min(0, Math.floor(Math.log10(size)) + 1) : 10 - whole));
  return (value < 0 ? '-' : '') + (text.includes('.') ? text.replace(/\.?0+$/, '') : text);
};

export const formatNumber = (value: number, pattern: string): string => {
  const sections = readPattern(pattern).filter((_, i) => i < 3);
  const section =
    value < 0 && sections.length > 1 ? sections[1] : value === 0 && sections.length > 2 ? sections[2] : sections[0];
  if (section.some((part) => part.type === 'date' || part.type === 'elapsed')) return formatDate(value, section);
  if (section.some((part) => part.type === 'general')) {
    return section
      .map((part) => (part.type === 'general' ? formatGeneral(value) : part.type === 'literal' ? part.text : ''))
      .join('');
  }
  if (!section.some((part) => part.type === 'digit')) {
    return section
      .map((part) =>
        part.type === 'literal' ? part.text : part.type === 'text' ? formatGeneral(value) : part.type === 'percent' ? '%' : '',
      )
      .join('');
  }
  const text = formatDigits(Math.abs(value), section);
  const showSign = value < 0 && sections.length < 2 && /[1-9]/.test(text);
  return showSign ? `-${text}` : text;
};

/** Text uses a fourth section, or a pattern containing "@". */
export const formatTextValue = (value: string, pattern: string): string => {
  const sections = readPattern(pattern);
  const section = sections[3] ?? sections.find((parts) => parts.some((part) => part.type === 'text'));
  if (!section) return value;
  return section.map((part) => (part.type === 'text' ? value : part.type === 'literal' ? part.text : '')).join('');
};

/** True for patterns that show a date or a time. */
export const isDatePattern = (pattern: string): boolean =>
  readPattern(pattern)[0].some((part) => part.type === 'date' || part.type === 'elapsed');
