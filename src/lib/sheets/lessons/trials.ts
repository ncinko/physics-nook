import { enter, lessonWorkbook } from './build.ts';
import { all, formulas } from './checks.ts';
import { G, TRIALS } from './data.ts';
import type { Lesson } from './types.ts';

const LAST = TRIALS.length + 1;
const DATA = `B2:B${LAST}`;
const VALID = TRIALS.filter((trial) => typeof trial === 'number').length;

export const trials: Lesson = {
  id: 'trials',
  title: 'Repeated trials',
  summary: 'Average repeated readings, find the standard error, and report g with its uncertainty.',
  minutes: 6,
  workbook: () => lessonWorkbook('Repeated trials', {
    A1: 'Trial', B1: 'Period (s)', ...Object.fromEntries(TRIALS.flatMap((trial, i) => [[`A${i + 2}`, i + 1], [`B${i + 2}`, trial]])),
    D1: 'Number of readings', D2: 'Average period (s)', D3: 'Standard deviation (s)', D4: 'Standard error (s)',
    D6: 'Length (m)', E6: 1, D7: 'Uncertainty of length (m)', E7: 0.002,
    D9: 'g (m/s²)', D10: 'Uncertainty of g (m/s²)', D11: 'Accepted g (m/s²)', E11: G, D12: 'Difference ÷ uncertainty',
  }, { headings: [1], formats: { [DATA]: '0.000', 'E2:E4': '0.000', 'E6:E7': '0.000', 'E9:E11': '0.00', E12: '0.0' }, widths: { D: 185, E: 110 } }),
  steps: [
    {
      id: 'statistics',
      title: 'Count, average and spread',
      body: [
        'The period of a 1 m pendulum was measured ten times. One trial failed.',
        `Use the readings in \`${DATA}\`. Calculate \`COUNT\` in \`E1\`, \`AVERAGE\` in \`E2\`, and \`STDEV\`, the standard deviation, in \`E3\`.`,
      ],
      target: { cells: 'E1:E3' },
      check: all(
        formulas({
          cells: 'E1', like: `=COUNT(${DATA})`,
          mistakes: [
            { like: `=COUNTA(${DATA})`, say: '`COUNTA` also counts text. Use `COUNT`, which counts only numbers.' },
            { like: `=SUM(${DATA})`, say: '`SUM` adds the readings. Use `COUNT` for the number of readings.' },
          ],
        }),
        formulas({
          cells: 'E2', like: `=AVERAGE(${DATA})`,
          mistakes: [
            { like: `=SUM(${DATA})/${TRIALS.length}`, say: `Divide by ${VALID}, the number of readings, not by ${TRIALS.length}.` },
            { like: `=MEDIAN(${DATA})`, say: 'This is the median. Use `AVERAGE`.' },
          ],
        }),
        formulas({
          cells: 'E3', like: `=STDEV(${DATA})`,
          mistakes: [
            { like: `=STDEVP(${DATA})`, say: '`STDEVP` divides by N. For a sample of readings, use `STDEV`, which divides by N − 1.' },
            { like: `=VAR(${DATA})`, say: 'This is the variance, the square of the standard deviation. Use `STDEV`.' },
          ],
        }),
      ),
      hints: [
        'All three functions use the same range.',
        `Type \`=COUNT(\`, drag over the readings in column B, type \`)\`, and press [[Enter]]. Repeat for the other two.`,
        `Type \`=COUNT(${DATA})\`, \`=AVERAGE(${DATA})\` and \`=STDEV(${DATA})\` in \`E1\` to \`E3\`.`,
      ],
      solve: (session) => enter(session, { E1: `=COUNT(${DATA})`, E2: `=AVERAGE(${DATA})`, E3: `=STDEV(${DATA})` }),
      after: 'These functions skip text, so the failed trial is not included. The standard deviation is the typical distance of one reading from the average.',
    },
    {
      id: 'error',
      title: 'Find the standard error',
      body: ['The standard error is the uncertainty of the average: the standard deviation divided by √N. Calculate it in `E4`.'],
      target: { cells: 'E4' },
      check: formulas({
        cells: 'E4', like: '=E3/SQRT(E1)',
        mistakes: [
          { like: '=E3/E1', say: 'Divide by the square root of N, `SQRT(E1)`.' },
          { like: '=SQRT(E3/E1)', say: 'Only N goes under the square root. Write `E3/SQRT(E1)`.' },
          { like: '=E2/SQRT(E1)', say: '`E2` is the average. Use the standard deviation, in `E3`.' },
        ],
      }),
      hints: ['You need two cells: `E3` and `E1`.', 'Use `SQRT(…)` for the square root of N.', 'Type `=E3/SQRT(E1)` in `E4`.'],
      solve: (session) => enter(session, { E4: '=E3/SQRT(E1)' }),
      after: 'The period is 2.004 ± 0.004 s. Round the uncertainty to one significant figure, and the average to the same decimal place.',
    },
    {
      id: 'g',
      title: 'Calculate g',
      body: ['In `E9`, calculate g = 4π²L / T² from the length in `E6` and the average period in `E2`.'],
      target: { cells: 'E9' },
      check: formulas({
        cells: 'E9', like: '=4*PI()^2*E6/E2^2',
        mistakes: [
          { like: '=4*PI()^2*E6/E2', say: 'The period is not squared. Write `E2^2`.' },
          { like: '=4*PI()*E6/E2^2', say: 'π is not squared. Write `PI()^2`.' },
          { like: '=4*PI()^2*E6/2.004^2', say: 'Use `E2` instead of the rounded period. The cell keeps every digit.' },
        ],
      }),
      hints: ['Use the formula from the first lesson with these cells.', 'L is in `E6` and T is in `E2`.', 'Type `=4*PI()^2*E6/E2^2` in `E9`.'],
      solve: (session) => enter(session, { E9: '=4*PI()^2*E6/E2^2' }),
    },
    {
      id: 'propagate',
      title: 'Find the uncertainty of g',
      body: [
        'Relative uncertainties add when you multiply or divide. T is squared, so its relative uncertainty counts twice: δg/g = δL/L + 2 δT/T.',
        'In `E10`, calculate δg = g (δL/L + 2 δT/T).',
      ],
      target: { cells: 'E10' },
      check: formulas({
        cells: 'E10', like: '=E9*(E7/E6+2*E4/E2)',
        mistakes: [
          { like: '=E9*(E7/E6+E4/E2)', say: 'The period is squared, so count its relative uncertainty twice: `2*E4/E2`.' },
          { like: '=E7/E6+2*E4/E2', say: 'This is the relative uncertainty δg/g. Multiply it by g, in `E9`.' },
          { like: '=E9*E7/E6+2*E4/E2', say: 'Put brackets around the sum, so that g multiplies both parts.' },
          { like: '=E9*(E7/E6+2*E3/E2)', say: '`E3` is the standard deviation. Use the standard error, in `E4`.' },
        ],
      }),
      hints: [
        'Add the relative uncertainties in brackets, then multiply by g.',
        'δL is in `E7`, L in `E6`, δT in `E4` and T in `E2`.',
        'Type `=E9*(E7/E6+2*E4/E2)` in `E10`.',
      ],
      solve: (session) => enter(session, { E10: '=E9*(E7/E6+2*E4/E2)' }),
      after: 'g = 9.83 ± 0.06 m/s². The period contributes more of this uncertainty than the length.',
      link: { href: '/measurement/uncertainty#propagation-bracket', label: 'Rules for combining uncertainties' },
    },
    {
      id: 'compare',
      title: 'Compare with the accepted value',
      body: ['In `E12`, divide the difference between your g and the accepted g by your uncertainty. Use `ABS(…)` to make the difference positive.'],
      target: { cells: 'E12' },
      check: formulas({
        cells: 'E12', like: '=ABS(E9-E11)/E10',
        mistakes: [
          { like: '=ABS(E9-E11)/E11', say: 'Divide by the uncertainty in `E10`, not by g.' },
          { like: '=(E11-E9)/E10', say: 'Put the difference inside `ABS(…)` to make it positive.' },
          { like: '=ABS(E9-E11/E10)', say: 'Close the bracket of `ABS` before you divide.' },
        ],
      }),
      hints: ['Subtract first, then divide.', 'The accepted value is in `E11` and your uncertainty in `E10`.', 'Type `=ABS(E9-E11)/E10` in `E12`.'],
      solve: (session) => enter(session, { E12: '=ABS(E9-E11)/E10' }),
      after: 'The result is less than 1, so the accepted value is within your uncertainty.',
    },
  ],
  closing: ['Report the average with its standard error. Keep every digit in the calculations, and round only the values you report.'],
};
