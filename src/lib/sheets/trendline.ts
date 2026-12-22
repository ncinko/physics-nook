/** Trendlines. They use the same least squares as LINEST and LOGEST, so the numbers agree. */
import type { Trendline } from './chartTypes.ts';
import { leastSquares } from './numeric.ts';

export interface TrendFit {
  /** From the highest power down, as LINEST lists them. For the others: the multiplier, then the constant of the formula. */
  coefficients: number[];
  /** Of the straight line that is really fitted: for an exponential, that of ln y against x, as in LOGEST. */
  rSquared: number;
  at: (x: number) => number;
  equation: string;
}

export const TREND_TYPES: { id: Trendline['type']; label: string }[] = [
  { id: 'linear', label: 'Linear' },
  { id: 'polynomial', label: 'Polynomial' },
  { id: 'exponential', label: 'Exponential' },
  { id: 'power', label: 'Power' },
  { id: 'logarithmic', label: 'Logarithmic' },
];

export const trendDegree = (trend: Trendline): number => (trend.type === 'polynomial' ? Math.max(2, Math.min(6, Math.round(trend.degree ?? 2))) : 1);

/** Four significant figures, or powers of ten when that would need many zeros. */
const short = (value: number): string => {
  const size = Math.abs(value);
  if (size === 0) return '0';
  if (size >= 1e6 || size < 1e-4) return value.toExponential(3).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2').replace('e', 'E');
  return String(Number(value.toPrecision(4)));
};

const withSign = (value: number, rest = ''): string => ` ${value < 0 ? '-' : '+'} ${short(Math.abs(value))}${rest}`;

/** A fit, or a sentence that says why there is none. */
export const fitTrend = (trend: Trendline, points: readonly { x: number; y: number }[]): TrendFit | string => {
  const { type } = trend;
  const degree = trendDegree(trend);
  const logX = type === 'power' || type === 'logarithmic';
  const logY = type === 'power' || type === 'exponential';
  const { label } = TREND_TYPES.find(({ id }) => id === type)!;
  if (logX && points.some(({ x }) => x <= 0)) return `A ${label.toLowerCase()} trendline needs every x value to be greater than 0.`;
  if (logY && points.some(({ y }) => y <= 0)) return `${label === 'Exponential' ? 'An exponential' : 'A power'} trendline needs every y value to be greater than 0.`;
  const xs = points.map(({ x }) => (logX ? Math.log(x) : x));
  const different = new Set(xs).size;
  if (different <= degree) return `This trendline needs at least ${degree + 1} points with different x values.`;
  const fit = leastSquares(
    points.map(({ y }) => (logY ? Math.log(y) : y)),
    Array.from({ length: degree }, (_, k) => xs.map((x) => x ** (k + 1))),
    true,
  );
  const { coefficients: c, intercept, rSquared } = fit;
  if (type === 'polynomial' || type === 'linear') {
    const down = [...c].reverse();
    const terms = down.map((value, i) => {
      const power = degree - i;
      const x = power === 1 ? '*x' : `*x^${power}`;
      return i ? withSign(value, x) : `${short(value)}${x}`;
    });
    return {
      coefficients: [...down, intercept],
      rSquared,
      at: (x) => down.reduce((total, value) => total * x + value, 0) * x + intercept,
      equation: terms.join('') + withSign(intercept),
    };
  }
  const [slope] = c;
  const factor = Math.exp(intercept);
  if (type === 'exponential') return { coefficients: [slope, factor], rSquared, at: (x) => factor * Math.exp(slope * x), equation: `${short(factor)}*e^(${short(slope)}*x)` };
  if (type === 'power') return { coefficients: [slope, factor], rSquared, at: (x) => factor * x ** slope, equation: `${short(factor)}*x^${slope < 0 ? `(${short(slope)})` : short(slope)}` };
  return { coefficients: [slope, intercept], rSquared, at: (x) => slope * Math.log(x) + intercept, equation: `${short(slope)}*ln(x)${withSign(intercept)}` };
};
