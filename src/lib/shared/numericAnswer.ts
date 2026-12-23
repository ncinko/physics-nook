// Checks a typed answer such as "-4.0 m/s" or "1.35 x 10^5 J" against a value
// with a unit. Any unit that measures the same thing is accepted and converted,
// so 135 kJ and 135000 J are the same answer.

export interface NumericAnswer {
  value: number;
  /** Leave out for a pure number, such as a ratio or a Lorentz factor. */
  unit?: string;
  /** Largest accepted difference as a fraction of the answer. Default 0.02. */
  tolerance?: number;
  /** Wrong answers worth explaining, in the same unit as `value`. */
  mistakes?: { value: number; explanation: string }[];
}

export type AnswerStatus =
  | 'correct'
  | 'empty'
  | 'unreadable'
  | 'missing-unit'
  | 'unknown-unit'
  | 'wrong-unit'
  | 'mistake'
  | 'sign'
  | 'power'
  | 'incorrect';

export interface AnswerCheck {
  status: AnswerStatus;
  /** What to tell the reader. Empty when correct. */
  message: string;
}

/** A unit as a multiple of SI base units, with the powers of m, kg, s, A and K. */
export interface Unit {
  factor: number;
  dims: number[];
}

const DEGREE = Math.PI / 180;
const NONE = [0, 0, 0, 0, 0];

// Symbols that take SI prefixes.
const PREFIXED: Record<string, Unit> = {
  m: { factor: 1, dims: [1, 0, 0, 0, 0] },
  g: { factor: 1e-3, dims: [0, 1, 0, 0, 0] },
  s: { factor: 1, dims: [0, 0, 1, 0, 0] },
  A: { factor: 1, dims: [0, 0, 0, 1, 0] },
  K: { factor: 1, dims: [0, 0, 0, 0, 1] },
  Hz: { factor: 1, dims: [0, 0, -1, 0, 0] },
  N: { factor: 1, dims: [1, 1, -2, 0, 0] },
  Pa: { factor: 1, dims: [-1, 1, -2, 0, 0] },
  J: { factor: 1, dims: [2, 1, -2, 0, 0] },
  W: { factor: 1, dims: [2, 1, -3, 0, 0] },
  C: { factor: 1, dims: [0, 0, 1, 1, 0] },
  V: { factor: 1, dims: [2, 1, -3, -1, 0] },
  'Ω': { factor: 1, dims: [2, 1, -3, -2, 0] },
  F: { factor: 1, dims: [-2, -1, 4, 2, 0] },
  T: { factor: 1, dims: [0, 1, -2, -1, 0] },
  eV: { factor: 1.602176634e-19, dims: [2, 1, -2, 0, 0] },
};

const PLAIN: Record<string, Unit> = {
  min: { factor: 60, dims: [0, 0, 1, 0, 0] },
  h: { factor: 3600, dims: [0, 0, 1, 0, 0] },
  mi: { factor: 1609.344, dims: [1, 0, 0, 0, 0] },
  mph: { factor: 0.44704, dims: [1, 0, -1, 0, 0] },
  rad: { factor: 1, dims: NONE },
  '°': { factor: DEGREE, dims: NONE },
  '%': { factor: 0.01, dims: NONE },
};

const PREFIXES: Record<string, number> = {
  p: 1e-12, n: 1e-9, 'μ': 1e-6, u: 1e-6, m: 1e-3, c: 1e-2, d: 1e-1, k: 1e3, M: 1e6, G: 1e9, T: 1e12,
};

// Unit names as people type them, singular.
const WORDS: Record<string, string> = {
  meter: 'm', metre: 'm', centimeter: 'cm', centimetre: 'cm', millimeter: 'mm', kilometer: 'km', kilometre: 'km',
  gram: 'g', kilogram: 'kg', second: 's', sec: 's', millisecond: 'ms', microsecond: 'μs', minute: 'min',
  hour: 'h', hr: 'h', mile: 'mi', newton: 'N', joule: 'J', kilojoule: 'kJ', watt: 'W', kilowatt: 'kW',
  pascal: 'Pa', hertz: 'Hz', coulomb: 'C', volt: 'V', ohm: 'Ω', farad: 'F', tesla: 'T', ampere: 'A', amp: 'A',
  kelvin: 'K', radian: 'rad', degree: '°', deg: '°', percent: '%',
};

const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** One spelling for minus signs, multiplication dots, powers and look-alike letters. */
const normalize = (text: string) =>
  text
    .replace(/[−–—]/g, '-')
    .replace(/[µμ]/g, 'μ')
    .replace(/\u2126/g, 'Ω')
    .replace(/[⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (run) => `^${[...run].map((c) => (c === '⁻' ? '-' : c === '⁺' ? '' : SUPERSCRIPTS.indexOf(c))).join('')}`)
    .replace(/\*\*/g, '^')
    .trim();

const lookUp = (symbol: string): Unit | null => {
  const known = PLAIN[symbol] ?? PREFIXED[symbol];
  if (known) return known;
  const word = symbol.toLowerCase();
  const name = WORDS[word] ?? WORDS[word.replace(/s$/, '')];
  if (name) return lookUp(name);
  const [prefix, rest] = [symbol.charAt(0), symbol.slice(1)];
  const base = PREFIXED[rest];
  const scale = PREFIXES[prefix];
  return base && scale ? { factor: base.factor * scale, dims: base.dims } : null;
};

/** Reads "m/s^2", "N·m", "kg m/s", "J/(kg K)" or "meters per second". Null if any part is unknown. */
export function parseUnit(text: string): Unit | null {
  const tokens = normalize(text).replace(/\bper\b/gi, '/').match(/[A-Za-zμΩ°%]+|\^?\(?[+-]?\d+\)?|[/()]|[^\s·⋅*.]/g) ?? [];
  let position = 0;

  const readGroup = (): Unit | null => {
    let unit: Unit = { factor: 1, dims: NONE };
    let divide = false;
    while (position < tokens.length && tokens[position] !== ')') {
      const token = tokens[position++]!;
      if (token === '/') {
        if (divide) return null;
        divide = true;
        continue;
      }
      let part = token === '(' ? readGroup() : lookUp(token);
      if (token === '(' && tokens[position++] !== ')') return null;
      if (!part) return null;
      const power = /^\^?\(?([+-]?\d+)\)?$/.exec(tokens[position] ?? '');
      let exponent = divide ? -1 : 1;
      if (power) {
        position += 1;
        exponent *= Number(power[1]);
      }
      const { factor, dims } = part;
      unit = { factor: unit.factor * factor ** exponent, dims: unit.dims.map((dim, i) => dim + dims[i]! * exponent) };
      divide = false;
    }
    return divide ? null : unit;
  };

  const unit = tokens.length > 0 ? readGroup() : null;
  return position === tokens.length ? unit : null;
}

const NUMBER = /^([+-]?(?:\d+\.?\d*|\.\d+))(?:[eE]([+-]?\d+)|\s*[x×*·⋅]\s*10\s*\^?\s*\(?([+-]?\d+)\)?)?\s*(.*)$/;

/** Splits "1.2 x 10^-3 m/s" into its number and its unit text. Null if it does not start with a number. */
export function parseQuantity(text: string): { value: number; unit: string } | null {
  const clean = normalize(text)
    .replace(/^.*=/, '')
    .replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1')
    .replace(/(\d),(?=\d)/g, '$1.')
    .replace(/^([+-])\s+/, '$1')
    .trim();
  const match = NUMBER.exec(clean.replace(/^([+-]?)\s*/, '$1'));
  if (!match) return null;
  const [, digits, e, power, unit] = match;
  // A second number means an unfinished calculation, not an answer.
  if (/^[\d.+\-/*(^]/.test(unit!)) return null;
  return { value: Number(digits) * 10 ** Number(e ?? power ?? 0), unit: unit!.trim() };
}

const sameDims = (a: Unit, b: Unit) => a.dims.every((dim, index) => dim === b.dims[index]);

export function checkNumericAnswer(text: string, answer: NumericAnswer): AnswerCheck {
  if (!text.trim()) return { status: 'empty', message: 'Type an answer first.' };
  const typed = parseQuantity(text);
  if (!typed) return { status: 'unreadable', message: 'Start with a number, such as 3.5 or 2.1e-3.' };

  const target = answer.unit ? parseUnit(answer.unit) : { factor: 1, dims: NONE };
  if (!target) throw new Error(`Unknown unit in a question: ${answer.unit}`);

  let given = target;
  if (typed.unit) {
    const unit = parseUnit(typed.unit);
    if (!unit) return { status: 'unknown-unit', message: `“${typed.unit}” is not a unit this box knows. Try a symbol, such as m/s or kg.` };
    if (!sameDims(unit, target)) {
      return answer.unit
        ? { status: 'wrong-unit', message: 'That unit measures a different kind of quantity. Follow the units through your calculation.' }
        : { status: 'wrong-unit', message: 'This answer is a pure number. The units cancel.' };
    }
    given = unit;
  } else if (answer.unit) {
    return { status: 'missing-unit', message: 'Add a unit to your answer.' };
  }

  const value = (typed.value * given.factor) / target.factor;
  const tolerance = answer.tolerance ?? 0.02;
  const near = (a: number, b: number) => Math.abs(a - b) <= tolerance * (Math.abs(b) || 1) * (1 + 1e-9);

  if (near(value, answer.value)) return { status: 'correct', message: '' };
  const mistake = answer.mistakes?.find((entry) => near(value, entry.value));
  if (mistake) return { status: 'mistake', message: mistake.explanation };
  if (near(-value, answer.value)) return { status: 'sign', message: 'The size is right. Check the sign.' };
  const powers = Math.round(Math.log10(Math.abs(value / answer.value)));
  if (Number.isFinite(powers) && powers !== 0 && near(value / 10 ** powers, answer.value)) {
    return { status: 'power', message: 'The digits are right, but the power of ten is off. Check your unit conversions.' };
  }
  return { status: 'incorrect', message: 'Not quite. Check your setup and try again.' };
}
