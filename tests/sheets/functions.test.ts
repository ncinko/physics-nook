import assert from 'node:assert/strict';
import { functions, signature } from '../../src/lib/sheets/functions/index.ts';
import { leastSquares } from '../../src/lib/sheets/numeric.ts';
import { parseFormula } from '../../src/lib/sheets/parser.ts';
import { isArray, isError, toRows } from '../../src/lib/sheets/values.ts';
import type { ArrayValue } from '../../src/lib/sheets/values.ts';
import { CASES } from './function-cases.ts';
import type { Expected } from './function-cases.ts';
import { engineOf, plain } from './helpers.ts';
import { NIST } from './nist.ts';

const REQUIRED = `SUM PRODUCT ABS SQRT POWER EXP LN LOG LOG10 PI SIN COS TAN ASIN ACOS ATAN ATAN2 SINH COSH TANH RADIANS DEGREES ROUND
ROUNDUP ROUNDDOWN MROUND CEILING FLOOR INT TRUNC MOD SIGN SUMIF SUMIFS SUMPRODUCT SUMSQ SUBTOTAL RAND RANDBETWEEN SEQUENCE
AVERAGE AVERAGEIF AVERAGEIFS MEDIAN MODE MIN MAX MINIFS MAXIFS COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS COUNTUNIQUE STDEV STDEV.S
STDEV.P STDEVP VAR VAR.S VAR.P VARP LARGE SMALL RANK PERCENTILE QUARTILE CORREL RSQ SLOPE INTERCEPT STEYX FORECAST LINEST LOGEST
TREND GROWTH NORM.DIST NORM.INV T.INV.2T CONFIDENCE.NORM FREQUENCY IF IFS AND OR NOT XOR SWITCH IFERROR IFNA TRUE FALSE NA LET
LAMBDA MAP VLOOKUP HLOOKUP XLOOKUP INDEX MATCH XMATCH CHOOSE OFFSET INDIRECT ROW COLUMN ROWS COLUMNS ADDRESS TRANSPOSE FILTER SORT
SORTN UNIQUE ARRAYFORMULA CONCAT CONCATENATE JOIN TEXTJOIN SPLIT LEFT RIGHT MID LEN FIND SEARCH SUBSTITUTE REPLACE TRIM UPPER LOWER
PROPER TEXT VALUE EXACT REPT CHAR CODE REGEXMATCH REGEXEXTRACT REGEXREPLACE TODAY NOW DATE TIME DATEVALUE TIMEVALUE YEAR MONTH DAY
HOUR MINUTE SECOND WEEKDAY DATEDIF EDATE EOMONTH DAYS NETWORKDAYS ISNUMBER ISTEXT ISBLANK ISERROR ISNA ISLOGICAL ISFORMULA N TYPE
ERROR.TYPE CONVERT`.split(/\s+/);

const relative = (actual: number, expected: number): number => Math.abs(actual - expected) / Math.max(Math.abs(expected), 1e-300);

const checkOne = (label: string, actual: unknown, expected: Expected): void => {
  if (typeof expected === 'number') {
    assert.ok(typeof actual === 'number' && (actual === expected || relative(actual, expected) < 1e-14 || Math.abs(actual - expected) < 1e-15), `${label}: got ${String(actual)}, expected ${expected}`);
  } else if (expected !== null && typeof expected === 'object' && 'near' in expected) {
    assert.ok(typeof actual === 'number' && Math.abs(actual - expected.near) <= expected.tol, `${label}: got ${String(actual)}, expected ${expected.near}`);
  } else assert.equal(actual, expected, label);
};

export const runFunctionTests = (): number => {
  // Every formula runs in H20, and again in H20 of a real sheet so the stored result is checked too.
  const failures: string[] = [];
  const covered = new Set<string>();
  for (const [formula, cells, expected] of CASES) {
    try {
      for (const call of parseFormula(formula).calls) covered.add(call);
    } catch { /* Some cases are meant to be unreadable. */ }
    try {
      const engine = engineOf({ ...cells, H20: formula });
      const actual = engine.evaluateFormula(formula, 's1', 19, 7);
      if (Array.isArray(expected)) {
        assert.ok(isArray(actual), `${formula}: got ${String(plain(actual as never))}, expected an array`);
        const rows = toRows(actual as ArrayValue).map((row) => row.map(plain));
        assert.deepEqual([rows.length, rows[0].length], [expected.length, expected[0].length], `${formula}: size`);
        expected.forEach((row, r) => row.forEach((value, c) => {
          checkOne(`${formula} [${r},${c}]`, rows[r][c], value);
          checkOne(`${formula} stored [${r},${c}]`, plain(engine.value('s1', 19 + r, 7 + c)), value);
        }));
      } else {
        assert.ok(!isArray(actual), `${formula}: got an array, expected ${String(expected)}`);
        checkOne(formula, plain(actual as never), expected);
        checkOne(`${formula} stored`, plain(engine.value('s1', 19, 7)), expected);
      }
      if (isError(actual)) assert.ok(actual.message.length > 15 && actual.origin, `${formula}: explains its error`);
    } catch (error) {
      failures.push((error as Error).message);
    }
  }
  assert.deepEqual(failures, [], `${failures.length} function cases failed`);

  assert.deepEqual(REQUIRED.filter((name) => !functions.has(name)), [], 'every planned function exists');
  assert.deepEqual([...functions.keys()].filter((name) => !covered.has(name)), [], 'every function has a test case');
  for (const def of functions.values()) {
    assert.ok(def.description.length > 10 && signature(def).startsWith(`${def.name}(`), `${def.name} is described`);
    const { calls } = parseFormula(`=${def.example}`);
    assert.ok(calls.includes(def.name) || def.name.includes('STDEV') || def.name.includes('VAR'), `${def.name}: its example uses it`);
    assert.ok(calls.every((call) => functions.has(call)), `${def.name}: its example uses known functions`);
  }

  // --- LINEST against certified results ---
  for (const reference of NIST) {
    const fit = leastSquares(reference.y, reference.x[0].map((_, j) => reference.x.map((row) => row[j])), reference.intercept);
    const estimates = [...(reference.intercept ? [[fit.intercept, fit.interceptError]] : []), ...fit.coefficients.map((c, i) => [c, fit.standardErrors[i]])];
    const agree = (what: string, actual: number, expected: number): void =>
      assert.ok(relative(actual, expected) < reference.tolerance, `${reference.name} ${what}: got ${actual}, certified ${expected}`);
    reference.estimates.forEach(([value, error], i) => {
      agree(`B${i}`, estimates[i][0], value);
      agree(`error of B${i}`, estimates[i][1], error);
    });
    for (const key of ['sigma', 'rSquared', 'f', 'df', 'ssRegression', 'ssResidual'] as const) agree(key, fit[key], reference[key]);
  }

  // The layout of the full table, through the formula. Data and answers: Excel's LINEST documentation.
  {
    const rows = [
      [2310, 2, 2, 20, 142000], [2333, 2, 2, 12, 144000], [2356, 3, 1.5, 33, 151000], [2379, 3, 2, 43, 150000],
      [2402, 2, 3, 53, 139000], [2425, 4, 2, 23, 169000], [2448, 2, 1.5, 99, 126000], [2471, 2, 2, 34, 142900],
      [2494, 3, 3, 23, 163000], [2517, 4, 4, 55, 169000], [2540, 2, 3, 22, 149000],
    ];
    const cells: Record<string, number | string> = { G1: '=LINEST(E1:E11,A1:D11,TRUE,TRUE)' };
    rows.forEach((row, r) => row.forEach((value, c) => { cells[`${'ABCDE'[c]}${r + 1}`] = value; }));
    const engine = engineOf(cells);
    const expected = [
      [-234.2371645, 2553.21066, 12529.76817, 27.64138737, 52317.83051],
      [13.26801148, 530.6691519, 400.0668382, 5.429374042, 12237.3616],
      [0.996747993, 970.5784629], [459.7536742, 6], [1732393319, 5652135.316],
    ];
    expected.forEach((row, r) => row.forEach((value, c) => {
      const actual = plain(engine.value('s1', r, 6 + c)) as number;
      assert.ok(relative(actual, value) < 1e-8, `LINEST table [${r},${c}]: ${actual}`);
    }));
    assert.equal(plain(engine.value('s1', 2, 8)), '#N/A');
  }
  // Two points: a perfect line, no scatter to measure.
  const two = engineOf({ A1: 1, A2: 2, B1: 3, B2: 5, D1: '=LINEST(B1:B2,A1:A2,TRUE,TRUE)' });
  assert.ok(Math.abs((plain(two.value('s1', 0, 3)) as number) - 2) < 1e-14);
  assert.equal(plain(two.value('s1', 1, 3)), 0);
  return CASES.length;
};
