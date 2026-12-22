import { enter, lessonWorkbook, showDecimals } from './build.ts';
import { all, decimals, formulas } from './checks.ts';
import { G, TRIALS } from './pendulum.ts';
import type { Lesson } from './types.ts';

const LAST = TRIALS.length + 1;
const DATA = `B2:B${LAST}`;
const VALID = TRIALS.filter((trial) => typeof trial === 'number').length;
const PLACES = 3;

export const trials: Lesson = {
  id: 'trials',
  title: 'Repeated trials',
  summary: 'Average repeated readings, find the standard error, and report g with an uncertainty.',
  minutes: 9,
  workbook: () => lessonWorkbook('Repeated trials', {
    A1: 'Trial', B1: 'Period (s)', ...Object.fromEntries(TRIALS.flatMap((trial, i) => [[`A${i + 2}`, i + 1], [`B${i + 2}`, trial]])),
    D1: 'Trials counted', D2: 'Average period (s)', D3: 'Standard deviation (s)', D4: 'Standard error (s)',
    D6: 'Length (m)', E6: 1, D7: 'Uncertainty of length (m)', E7: 0.002,
    D9: 'g (m/s²)', D10: 'Uncertainty of g (m/s²)', D11: 'Accepted g (m/s²)', E11: G, D12: 'Difference ÷ uncertainty',
  }, { headings: [1], formats: { [DATA]: '0.000', 'E6:E7': '0.000' }, widths: { D: 185, E: 110 } }),
  steps: [
    {
      id: 'welcome',
      title: 'The same thing, ten times',
      body: [
        'The period of a 1 m pendulum was measured ten times. The data is simulated. The readings differ, although the pendulum did not change.',
        'That scatter tells you how far to trust the result. You will turn it into an uncertainty, and then into an uncertainty of g.',
      ],
      target: { cells: `A1:B${LAST}` },
      link: { href: '/measurement/uncertainty', label: 'What an uncertainty is' },
    },
    {
      id: 'count',
      title: 'Count the readings',
      body: [`One trial went wrong. In \`E1\`, let the sheet count the numbers: \`=COUNT(${DATA})\`.`],
      target: { cells: 'E1' },
      check: formulas({
        cells: 'E1', like: `=COUNT(${DATA})`,
        mistakes: [
          { like: `=COUNTA(${DATA})`, say: '`COUNTA` counts everything, the word in the failed trial included. `COUNT` counts only numbers.' },
          { like: `=SUM(${DATA})`, say: '`SUM` adds the readings up. `COUNT` says how many there are.' },
        ],
      }),
      hints: ['You could count by eye, but not in a run of thousands.', `Type \`=COUNT(\`, drag over the readings in column B, and press [[Enter]].`, `Type \`=COUNT(${DATA})\` in \`E1\`.`],
      solve: (session) => enter(session, { E1: `=COUNT(${DATA})` }),
      after: `There are ${VALID}, not ${TRIALS.length}. The functions in this lesson skip text, so a word marks a failed trial safely. A 0 would have counted as a reading.`,
    },
    {
      id: 'average',
      title: 'The best estimate',
      body: ['In `E2`, average the readings with `AVERAGE`.'],
      target: { cells: 'E2' },
      check: formulas({
        cells: 'E2', like: `=AVERAGE(${DATA})`,
        mistakes: [
          { like: `=SUM(${DATA})/${TRIALS.length}`, say: `That divides by ${TRIALS.length}, but only ${VALID} trials gave a reading.` },
          { like: `=MEDIAN(${DATA})`, say: 'That is the median, the reading in the middle. Use `AVERAGE` here.' },
        ],
      }),
      hints: ['It works on the same cells as the count.', 'A function name, then the range in brackets.', `Type \`=AVERAGE(${DATA})\` in \`E2\`.`],
      solve: (session) => enter(session, { E2: `=AVERAGE(${DATA})` }),
    },
    {
      id: 'spread',
      title: 'The spread of one reading',
      body: ['In `E3`, find the standard deviation with `STDEV`.', 'It is the typical distance of a single reading from the average. About two readings in three lie within one standard deviation.'],
      target: { cells: 'E3' },
      check: formulas({
        cells: 'E3', like: `=STDEV(${DATA})`,
        mistakes: [
          { like: `=STDEVP(${DATA})`, say: 'This version divides by N and is meant for complete data. A few trials are only a sample, so use `STDEV`, which divides by N − 1.' },
          { like: `=VAR(${DATA})`, say: 'That is the variance, the square of the standard deviation. Use `STDEV`.' },
        ],
      }),
      hints: ['It takes the same range once more.', 'The function is called `STDEV`.', `Type \`=STDEV(${DATA})\` in \`E3\`.`],
      solve: (session) => enter(session, { E3: `=STDEV(${DATA})` }),
    },
    {
      id: 'error',
      title: 'The uncertainty of the average',
      body: [
        'An average is steadier than one reading, because highs and lows partly cancel. Its uncertainty is the standard error: the standard deviation divided by √N.',
        'Work it out in `E4`, from `E3` and the count in `E1`.',
      ],
      target: { cells: 'E4' },
      check: formulas({
        cells: 'E4', like: '=E3/SQRT(E1)',
        mistakes: [
          { like: '=E3/E1', say: 'That divides by N. The standard error divides by the square root of N, `SQRT(E1)`.' },
          { like: '=SQRT(E3/E1)', say: 'Only N goes under the root. Write `E3/SQRT(E1)`.' },
          { like: '=E2/SQRT(E1)', say: '`E2` is the average. The standard error starts from the standard deviation, in `E3`.' },
        ],
      }),
      hints: ['Two cells you already have are all you need.', 'Divide the standard deviation by `SQRT(…)` of the count.', 'Type `=E3/SQRT(E1)` in `E4`.'],
      solve: (session) => enter(session, { E4: '=E3/SQRT(E1)' }),
      after: 'More trials help, but slowly: four times as many readings halve the standard error. They do not help at all against a systematic error, such as a length measured wrongly.',
    },
    {
      id: 'round',
      title: 'Show sensible digits',
      body: [
        'Report an uncertainty to one significant figure, and the value to the same decimal place. The standard error here is 0.004 s, so both need three decimals.',
        'Click `E2`, hold Ctrl (⌘ on a Mac) and click `E4`. Then use Decrease decimal places until three are left. Do not use `ROUND`.',
      ],
      target: { cells: 'E2:E4', action: 'fewerDecimals', path: [] },
      check: all(
        formulas({ cells: 'E2', like: `=AVERAGE(${DATA})` }), formulas({ cells: 'E4', like: '=E3/SQRT(E1)' }),
        decimals('E2', PLACES), decimals('E4', PLACES),
      ),
      hints: [
        'The button changes how a number looks. `ROUND` would change the number itself, and everything worked out from it.',
        'You can also do the two cells one after the other.',
        '`E2` shows `2.004` and `E4` shows `0.004`.',
      ],
      solve: (session) => {
        showDecimals(session, 'E2', PLACES);
        showDecimals(session, 'E4', PLACES);
      },
      after: 'The period is 2.004 ± 0.004 s. The cells still hold all their digits, and the next formulas use them. Round only what you report.',
    },
    {
      id: 'g',
      title: 'Work out g',
      body: ['In `E9`, calculate g = 4π²L / T² from the length in `E6` and the average period in `E2`.'],
      target: { cells: 'E9' },
      check: formulas({
        cells: 'E9', like: '=4*PI()^2*E6/E2^2',
        mistakes: [
          { like: '=4*PI()^2*E6/E2', say: 'The period is not squared. Write `E2^2`.' },
          { like: '=4*PI()*E6/E2^2', say: 'π is not squared. Write `PI()^2`.' },
          { like: '=4*PI()^2*E6/2.004^2', say: 'Do not type the rounded period. Point at `E2`, which holds all its digits.' },
        ],
      }),
      hints: ['It is the formula from the first lesson, with other cells.', 'The length is in `E6`, the period in `E2`.', 'Type `=4*PI()^2*E6/E2^2` in `E9`.'],
      solve: (session) => enter(session, { E9: '=4*PI()^2*E6/E2^2' }),
    },
    {
      id: 'propagate',
      title: 'Its uncertainty',
      body: [
        'When you multiply or divide, relative uncertainties add. T² is T times T, so the relative uncertainty of T counts twice: δg/g = δL/L + 2 δT/T.',
        'In `E10`, work out δg. Multiply g by that sum in brackets.',
      ],
      target: { cells: 'E10' },
      check: formulas({
        cells: 'E10', like: '=E9*(E7/E6+2*E4/E2)',
        mistakes: [
          { like: '=E9*(E7/E6+E4/E2)', say: 'The period is squared, so its relative uncertainty counts twice: `2*E4/E2`.' },
          { like: '=E7/E6+2*E4/E2', say: 'That is the relative uncertainty δg/g. Multiply it by g, in `E9`.' },
          { like: '=E9*E7/E6+2*E4/E2', say: 'Without brackets, g multiplies only the first part. Put brackets around the sum.' },
          { like: '=E9*(E7/E6+2*E3/E2)', say: '`E3` is the spread of one reading. The uncertainty of the average is in `E4`.' },
        ],
      }),
      hints: [
        'First the relative uncertainties, added in brackets. Then multiply by g.',
        'δL is in `E7`, L in `E6`, δT in `E4` and T in `E2`.',
        'Type `=E9*(E7/E6+2*E4/E2)` in `E10`.',
      ],
      solve: (session) => enter(session, { E10: '=E9*(E7/E6+2*E4/E2)' }),
      after: 'So g = 9.83 ± 0.06 m/s². Compare the two parts: the period contributes more than the length, so better timing would help most.',
      link: { href: '/measurement/uncertainty#propagation-bracket', label: 'Where these rules come from' },
    },
    {
      id: 'compare',
      title: 'Does it agree?',
      body: ['In `E12`, divide the difference between your g and the accepted value by your uncertainty. `ABS(…)` drops the sign of the difference.'],
      target: { cells: 'E12' },
      check: formulas({
        cells: 'E12', like: '=ABS(E9-E11)/E10',
        mistakes: [
          { like: '=ABS(E9-E11)/E11', say: 'That compares with g itself. Divide by the uncertainty in `E10` to see whether the difference matters.' },
          { like: '=(E11-E9)/E10', say: 'The size is right, but the sign should go. Put the difference in `ABS(…)`.' },
          { like: '=ABS(E9-E11/E10)', say: 'Close the bracket of `ABS` after the difference, before you divide.' },
        ],
      }),
      hints: ['Difference first, then divide.', 'The accepted value is in `E11`, your uncertainty in `E10`.', 'Type `=ABS(E9-E11)/E10` in `E12`.'],
      solve: (session) => enter(session, { E12: '=ABS(E9-E11)/E10' }),
      after: 'It is below 1, so the accepted value lies inside your range: the measurement agrees with it. Well above 2 would mean a mistake, or something the uncertainty leaves out.',
    },
  ],
  closing: [
    'Repeat a measurement, average it, and take the standard error as the uncertainty of the average.',
    'Keep every digit while you calculate. Choose the decimals at the end, to match the uncertainty.',
  ],
};
