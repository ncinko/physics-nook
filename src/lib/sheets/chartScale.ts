/** Axes: how far they reach, where the ticks go and what they say. */
import { niceTicks } from '../kinematics/videoAnalysis.ts';
import type { ChartAxis } from './chartTypes.ts';
import { formatNumber, isDatePattern } from './numberFormat.ts';

export interface Tick {
  value: number;
  label: string;
}

export interface Scale {
  min: number;
  max: number;
  ticks: Tick[];
  /** Fainter lines between the ticks of a log axis. */
  minor: number[];
  /** 0 at the start of the axis, 1 at its end. */
  at: (value: number) => number;
}

const TIME_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400].map((seconds) => seconds / 86400);

const stepOf = (min: number, max: number, target: number, isDate: boolean): number => {
  const raw = (max - min) / target;
  if (isDate && raw < 1) return TIME_STEPS.find((step) => step >= raw) ?? 1;
  const [first, second] = niceTicks(0, max - min, target);
  return second === undefined ? max - min : second - first;
};

/** The same number of decimals on every tick, as many as the step between them needs. */
const tickLabel = (step: number, largest: number, format?: string): ((value: number) => string) => {
  const decimals = (scale: number): string => {
    const count = Math.max(0, -Math.floor(Math.log10(step * scale) + 1e-9));
    return count ? `.${'0'.repeat(Math.min(12, count))}` : '';
  };
  if (format && isDatePattern(format)) return (value) => formatNumber(value, format);
  if (format?.includes('%')) return (value) => formatNumber(value, `0${decimals(100)}%`);
  const money = format?.includes('$') ? '$' : '';
  if (!money && (largest >= 1e6 || largest < 1e-3)) {
    const digits = Math.max(0, Math.floor(Math.log10(largest) + 1e-9) - Math.floor(Math.log10(step) + 1e-9));
    return (value) => (value === 0 ? '0' : formatNumber(value, `0${digits ? `.${'0'.repeat(digits)}` : ''}E+00`));
  }
  return (value) => formatNumber(value, `${money}${largest >= 10_000 || money ? '#,##0' : '0'}${decimals(1)}`);
};

const logScale = (axis: ChartAxis, values: readonly number[]): Scale => {
  const positive = values.filter((value) => value > 0);
  const low = positive.reduce((a, b) => Math.min(a, b), Infinity);
  const high = positive.reduce((a, b) => Math.max(a, b), -Infinity);
  let min = axis.min !== undefined && axis.min > 0 ? axis.min : positive.length ? 10 ** Math.floor(Math.log10(low) + 1e-9) : 1;
  let max = axis.max !== undefined && axis.max > 0 ? axis.max : positive.length ? 10 ** Math.ceil(Math.log10(high) - 1e-9) : 10;
  if (max <= min) {
    if (axis.max === undefined) max = min * 10;
    else min = max / 10;
  }
  const from = Math.floor(Math.log10(min) + 1e-9);
  const to = Math.ceil(Math.log10(max) - 1e-9);
  const every = Math.ceil((to - from) / 10);
  const inside = (value: number): boolean => value >= min * (1 - 1e-9) && value <= max * (1 + 1e-9);
  const ticks: number[] = [];
  const minor: number[] = [];
  for (let power = from; power <= to; power += 1) {
    for (let digit = 1; digit < 10; digit += 1) {
      const value = Number(`${digit}e${power}`);
      if (!inside(value)) continue;
      const isTick = digit === 1 ? (power - from) % every === 0 : to - from <= 2 && (digit === 2 || digit === 5);
      if (isTick) ticks.push(value);
      else if (to - from <= 5) minor.push(value);
    }
  }
  return {
    min, max, minor,
    ticks: ticks.map((value) => ({ value, label: value >= 1e6 || value < 1e-3 ? formatNumber(value, '0E+00') : String(value) })),
    at: (value) => Math.log(value / min) / Math.log(max / min),
  };
};

/** `zero` keeps 0 on the axis, which bars need: their length is the value. */
export const numberScale = (axis: ChartAxis, values: readonly number[], target: number, { zero = false, whole = false, format }: { zero?: boolean; whole?: boolean; format?: string } = {}): Scale => {
  if (axis.log) return logScale(axis, values);
  let low = values.reduce((a, b) => Math.min(a, b), Infinity);
  let high = values.reduce((a, b) => Math.max(a, b), -Infinity);
  if (low > high) [low, high] = [0, 1];
  // Zero is worth showing when the data comes near it.
  if (zero || (low > 0 && low <= (high - low) / 2)) low = Math.min(low, 0);
  if (zero || (high < 0 && -high <= (high - low) / 2)) high = Math.max(high, 0);
  const pad = low === high ? Math.abs(low) / 2 || 1 : 0;
  low = axis.min ?? low - pad;
  high = axis.max ?? high + pad;
  if (low >= high) {
    if (axis.max === undefined) high = low + (Math.abs(low) || 1);
    else low = high - (Math.abs(high) || 1);
  }
  // Counting has no halves.
  const step = Math.max(whole ? 1 : 0, stepOf(low, high, Math.max(2, target), format !== undefined && isDatePattern(format)));
  const min = axis.min ?? Math.floor(low / step + 1e-9) * step;
  const max = axis.max ?? Math.ceil(high / step - 1e-9) * step;
  const label = tickLabel(step, Math.max(Math.abs(min), Math.abs(max)), format);
  const ticks: Tick[] = [];
  for (let i = Math.ceil(min / step - 1e-9); i <= Math.floor(max / step + 1e-9); i += 1) {
    const value = Number((i * step).toPrecision(12));
    ticks.push({ value, label: label(value) });
  }
  return { min, max, ticks, minor: [], at: (value) => (value - min) / (max - min) };
};

export interface Buckets {
  start: number;
  width: number;
  count: number;
}

const MAX_BUCKETS = 200;

/** Groups for a histogram. A value on a limit belongs to the group above it. */
export const bucketsFor = (values: readonly number[], width?: number): Buckets => {
  if (!values.length) return { start: 0, width: 1, count: 1 };
  const low = values.reduce((a, b) => Math.min(a, b));
  const high = values.reduce((a, b) => Math.max(a, b));
  const wanted = Math.max(4, Math.min(20, Math.ceil(Math.sqrt(values.length)) + 1));
  const chosen = width && width > 0 && (high - low) / width <= MAX_BUCKETS ? width : low === high ? Math.abs(low) / 10 || 1 : stepOf(low, high, wanted, false);
  const start = Math.floor(low / chosen + 1e-9) * chosen;
  return { start, width: chosen, count: Math.floor((high - start) / chosen + 1e-9) + 1 };
};

export const bucketOf = (value: number, { start, width, count }: Buckets): number => Math.max(0, Math.min(count - 1, Math.floor((value - start) / width + 1e-9)));
