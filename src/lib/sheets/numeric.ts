/** Numerical routines behind the maths and statistics functions. */

/**
 * Rounds half away from zero on the decimal digits a person sees, so 2.675 to
 * two places is 2.68 even though its stored binary value is slightly below.
 */
export const roundTo = (
  value: number,
  places: number,
  mode: 'half' | 'up' | 'down' = 'half',
): number => {
  const p = Math.trunc(places);
  if (!Number.isFinite(value) || value === 0) return value;
  const magnitude = Math.floor(Math.log10(Math.abs(value)));
  if (p + magnitude >= 15) return value;
  if (p + magnitude < -1) return mode === 'up' ? Math.sign(value) * Number(`1e${-p}`) : 0;
  const [mantissa, exponent] = Math.abs(value).toExponential(14).split('e');
  const scaled = Number(`${mantissa}e${Number(exponent) + p}`);
  const whole = mode === 'half' ? Math.floor(scaled + 0.5) : mode === 'up' ? Math.ceil(scaled) : Math.floor(scaled);
  return Math.sign(value) * Number(`${whole}e${-p}`);
};

/** Neumaier summation keeps small terms that plain addition loses. */
export const sum = (values: readonly number[]): number => {
  let total = 0;
  let carry = 0;
  for (const value of values) {
    const next = total + value;
    carry += Math.abs(total) >= Math.abs(value) ? total - next + value : value - next + total;
    total = next;
  }
  const result = total + carry;
  return Number.isNaN(result) ? total : result;
};

export const mean = (values: readonly number[]): number => sum(values) / values.length;

export const sumSquaredDeviations = (values: readonly number[]): number => {
  const centre = mean(values);
  const deviations = values.map((value) => value - centre);
  // The second term removes the rounding error left in the mean itself.
  return sum(deviations.map((d) => d * d)) - sum(deviations) ** 2 / values.length;
};

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];

export const logGamma = (x: number): number => {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - logGamma(1 - x);
  const z = x - 1;
  let series = LANCZOS[0];
  for (let i = 1; i < LANCZOS.length; i += 1) series += LANCZOS[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(series);
};

/** Complementary error function: a series near zero, a continued fraction further out. */
export const erfc = (x: number): number => {
  if (x < 0) return 2 - erfc(-x);
  if (x < 2) {
    let term = x;
    let total = x;
    for (let n = 1; n < 100 && Math.abs(term) > 1e-17 * Math.abs(total); n += 1) {
      term *= (-x * x) / n;
      total += term / (2 * n + 1);
    }
    return 1 - (2 / Math.sqrt(Math.PI)) * total;
  }
  if (x > 27) return 0;
  let fraction = x;
  for (let n = 120; n > 0; n -= 1) fraction = x + n / 2 / fraction;
  return Math.exp(-x * x) / (Math.sqrt(Math.PI) * fraction);
};

export const normalCdf = (z: number): number => 0.5 * erfc(-z / Math.SQRT2);
export const normalPdf = (z: number): number => Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);

export const normalInverse = (p: number): number => {
  if (p === 0.5) return 0;
  if (p > 0.5) return -normalInverse(1 - p);
  let low = -40;
  let high = 0;
  for (let i = 0; i < 60; i += 1) {
    const middle = (low + high) / 2;
    if (normalCdf(middle) < p) low = middle;
    else high = middle;
  }
  const z = (low + high) / 2;
  return z - (normalCdf(z) - p) / normalPdf(z);
};

/** Regularised incomplete beta function, by Lentz's continued fraction. */
export const incompleteBeta = (x: number, a: number, b: number): number => {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - incompleteBeta(1 - x, b, a);
  const front = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x),
  );
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  d = 1 / (Math.abs(d) < tiny ? tiny : d);
  let h = d;
  for (let m = 1; m <= 1000; m += 1) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    let change = 1;
    for (const term of [even, odd]) {
      d = 1 + term * d;
      d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = 1 + term / c;
      if (Math.abs(c) < tiny) c = tiny;
      change = c * d;
      h *= change;
    }
    if (Math.abs(change - 1) < 1e-16) break;
  }
  return (front * h) / a;
};

/** The t value that leaves probability `p` in the two tails together. */
export const tInverseTwoTailed = (p: number, df: number): number => {
  if (p >= 1) return 0;
  const tails = (t: number): number => incompleteBeta(df / (df + t * t), df / 2, 0.5);
  let high = 1;
  while (tails(high) > p && high < 1e150) high *= 2;
  let low = 0;
  for (let i = 0; i < 200; i += 1) {
    const middle = (low + high) / 2;
    if (middle === low || middle === high) break;
    if (tails(middle) > p) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
};

export interface LeastSquares {
  /** One per predictor, in the order given. Redundant predictors get 0. */
  coefficients: number[];
  intercept: number;
  standardErrors: number[];
  interceptError: number;
  rSquared: number;
  /** Standard error of y about the fit. */
  sigma: number;
  f: number;
  df: number;
  ssRegression: number;
  ssResidual: number;
}

/**
 * Least squares by Householder QR with column pivoting. The normal equations
 * would square the condition number and lose half the digits on fits such as a
 * high-order polynomial. `columns` holds one array per predictor.
 */
export const leastSquares = (
  y: readonly number[],
  columns: readonly (readonly number[])[],
  withIntercept: boolean,
): LeastSquares => {
  const n = y.length;
  const k = columns.length;
  const centre = (values: readonly number[]): number => (withIntercept ? mean(values) : 0);
  const yMean = centre(y);
  const xMeans = columns.map(centre);
  const centred = columns.map((column, j) => column.map((value) => value - xMeans[j]));
  const scales = centred.map((column) => Math.hypot(...column) || 1);
  const a = centred.map((column, j) => column.map((value) => value / scales[j]));
  const rhs = y.map((value) => value - yMean);
  const ssTotal = sum(rhs.map((value) => value * value));

  const order = columns.map((_, j) => j);
  const diagonal: number[] = [];
  const limit = Math.min(k, withIntercept ? n - 1 : n);
  let rank = 0;
  for (; rank < limit; rank += 1) {
    let best = rank;
    let bestNorm = -1;
    for (let j = rank; j < k; j += 1) {
      const norm = Math.hypot(...a[j].slice(rank));
      if (norm > bestNorm) {
        best = j;
        bestNorm = norm;
      }
    }
    if (bestNorm < 1e-13) break;
    [a[rank], a[best]] = [a[best], a[rank]];
    [order[rank], order[best]] = [order[best], order[rank]];
    const v = a[rank];
    const alpha = v[rank] > 0 ? -bestNorm : bestNorm;
    v[rank] -= alpha;
    diagonal.push(alpha);
    let vv = 0;
    for (let i = rank; i < n; i += 1) vv += v[i] * v[i];
    const reflect = (target: number[]): void => {
      let dot = 0;
      for (let i = rank; i < n; i += 1) dot += v[i] * target[i];
      const factor = (2 * dot) / vv;
      for (let i = rank; i < n; i += 1) target[i] -= factor * v[i];
    };
    for (let j = rank + 1; j < k; j += 1) reflect(a[j]);
    reflect(rhs);
  }

  /** R is upper triangular: R[i][j] is a[j][i] above the diagonal. */
  const backSolve = (b: readonly number[]): number[] => {
    const x = b.slice(0, rank);
    for (let i = rank - 1; i >= 0; i -= 1) {
      for (let j = i + 1; j < rank; j += 1) x[i] -= a[j][i] * x[j];
      x[i] /= diagonal[i];
    }
    return x;
  };
  const scaled = backSolve(rhs);
  const coefficients = new Array<number>(k).fill(0);
  for (let i = 0; i < rank; i += 1) coefficients[order[i]] = scaled[i] / scales[order[i]];
  const intercept = withIntercept
    ? sum([yMean, ...coefficients.map((c, j) => -c * xMeans[j])])
    : 0;

  let ssResidual = 0;
  for (let i = rank; i < n; i += 1) ssResidual += rhs[i] * rhs[i];
  let ssRegression = 0;
  for (let i = 0; i < rank; i += 1) ssRegression += rhs[i] * rhs[i];
  // On a perfect fit only rounding dust is left; report the fit as perfect.
  if (ssResidual < ssTotal * 1e-28) ssResidual = 0;

  const df = n - rank - (withIntercept ? 1 : 0);
  const variance = df > 0 ? ssResidual / df : NaN;
  const sigma = Math.sqrt(variance);

  // Columns of R⁻¹ give the covariance matrix R⁻¹R⁻ᵀ without forming XᵀX.
  const inverse = Array.from({ length: rank }, (_, j) =>
    backSolve(Array.from({ length: rank }, (_, i) => (i === j ? 1 : 0))),
  );
  const standardErrors = new Array<number>(k).fill(0);
  for (let i = 0; i < rank; i += 1) {
    standardErrors[order[i]] = (sigma * Math.hypot(...inverse.map((column) => column[i]))) / scales[order[i]];
  }
  const meanTerm = Math.hypot(
    1 / Math.sqrt(n),
    ...inverse.map((column) =>
      column.reduce((total, value, i) => total + (value * xMeans[order[i]]) / scales[order[i]], 0),
    ),
  );
  return {
    coefficients,
    intercept,
    standardErrors,
    interceptError: withIntercept ? sigma * meanTerm : NaN,
    rSquared: ssTotal === 0 ? 1 : ssRegression / (ssRegression + ssResidual),
    sigma,
    f: rank > 0 && df > 0 ? ssRegression / rank / variance : NaN,
    df,
    ssRegression,
    ssResidual,
  };
};
