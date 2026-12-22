import { enter, fillDown, fillRight, lessonWorkbook } from './build.ts';
import { all, filled, formulas, numbers, stopsBefore } from './checks.ts';
import { G, LENGTHS, PERIODS } from './data.ts';
import type { Lesson } from './types.ts';

const LAST = LENGTHS.length + 1;
const WORLDS = { Moon: 1.62, Mars: 3.71, Earth: G };
/** The second table: g along row 10, lengths down from row 11. */
const PLANS = [0.25, 0.5, 1];
const END = 10 + PLANS.length;
const MISTAKES = (g: string) => [
  { like: `=2*PI()*SQRT(${g}/A2)`, say: 'The fraction is upside down. Divide the length by g.' },
  { like: `=2*PI()*SQRT(A2)/${g}`, say: 'g belongs under the square root too. Move it inside the brackets of `SQRT`.' },
  { like: `=2*PI()*A2/${g}`, say: 'The square root is missing. Put the division inside `SQRT(…)`.' },
  { like: `=SQRT(A2/${g})`, say: 'The `2*PI()*` before the square root is missing.' },
];

export const constants: Lesson = {
  id: 'constants',
  title: 'Constants and $',
  summary: 'Keep a constant in one cell, and use $ to stop a reference from changing.',
  minutes: 6,
  workbook: () => lessonWorkbook('Constants and $', {
    A1: 'Length (m)', B1: 'Measured period (s)', C1: 'Predicted period (s)', E1: 'g (m/s²)',
    ...Object.fromEntries(LENGTHS.flatMap((length, i) => [[`A${i + 2}`, length], [`B${i + 2}`, PERIODS[i]]])),
    ...Object.fromEntries(Object.entries(WORLDS).flatMap(([name, g], i) => [[`${'BCD'[i]}9`, name], [`${'BCD'[i]}10`, g]])),
    A10: 'Length (m) \\ g (m/s²)', ...Object.fromEntries(PLANS.map((length, i) => [`A${11 + i}`, length])),
  }, { headings: [1, 9], formats: { [`B2:C${LAST}`]: '0.000', [`B11:D${END}`]: '0.00' }, widths: { A: 145, B: 145, C: 145 } }),
  steps: [
    {
      id: 'constant',
      title: 'Put g in its own cell',
      body: [
        'You will predict the period of a pendulum with T = 2π√(L/g) and compare it with the measurements in column B.',
        `Type \`${G}\` in \`F1\`. All the formulas will use this cell, so you can change g in one place.`,
      ],
      target: { cells: 'F1' },
      check: numbers({ F1: G }),
      hints: ['The label in `E1` already has the unit.', 'Click `F1`, type the number, and press [[Enter]].', `Type \`${G}\` in \`F1\`.`],
      solve: (session) => enter(session, { F1: G }),
    },
    {
      id: 'predict',
      title: 'Predict the period',
      body: [
        'In `C2`, calculate 2π√(L/g) with the length in `A2` and g in `F1`. Type `SQRT(…)` for a square root.',
        `Then fill the formula down to \`C${LAST}\`.`,
      ],
      target: { cells: `C2:C${LAST}` },
      check: all(
        formulas({ cells: 'C2', like: '=2*PI()*SQRT(A2/F1)', mistakes: MISTAKES('F1'), wrong: '`C2` does not match 2π√(L/g). Put the whole division inside the brackets of `SQRT`.' }),
        filled('C3'),
      ),
      hints: ['Write it in this order: 2, π, square root of a division.', 'Put the length divided by g inside `SQRT(…)`.', 'Type `=2*PI()*SQRT(A2/F1)` in `C2`, then double-click its fill handle.'],
      solve: (session) => {
        enter(session, { C2: '=2*PI()*SQRT(A2/F1)' });
        fillDown(session, 'C2', LAST);
      },
      after: 'If you see `#DIV/0!`, click `C3`. Both references moved down a row, so it divides by `F2`, which is empty. The next step fixes this.',
    },
    {
      id: 'dollar',
      title: 'Lock a reference with $',
      body: [
        'Double-click `C2` and put the cursor on `F1`. Press [[F4]] to change it to `$F$1`, press [[Enter]], and fill down again.',
        '`$F$1` does not change when you copy the formula. `A2` still changes from row to row.',
      ],
      target: { cells: `C2:C${LAST}` },
      check: all(stopsBefore(`C${LAST + 1}`), formulas({ cells: `C2:C${LAST}`, like: '=2*PI()*SQRT(A2/$F$1)', mistakes: MISTAKES('$F$1') })),
      hints: [
        'Lock only g. The length should change from row to row.',
        'You can also type the `$` signs. Change `C2` first, then fill down again.',
        `Type \`=2*PI()*SQRT(A2/$F$1)\` in \`C2\` and fill down to \`C${LAST}\`.`,
      ],
      solve: (session) => {
        enter(session, { C2: '=2*PI()*SQRT(A2/$F$1)' });
        fillDown(session, 'C2', LAST);
      },
      after: 'Change g in `F1` to see every prediction update.',
    },
    {
      id: 'mixed',
      title: 'Lock only the row or column',
      body: [
        'The second table needs the period for three lengths and three values of g. One formula in `B11` can fill it.',
        '`$A11` locks the column, so the length always comes from column A. `B$10` locks the row, so g always comes from row 10. Press [[F4]] again to switch between these forms.',
        `Write the formula in \`B11\`. Drag its fill handle to \`D11\`, then drag the handle of \`B11:D11\` down to row ${END}.`,
      ],
      target: { cells: `B11:D${END}` },
      check: all(stopsBefore(`B${END + 1}`), formulas({
        cells: `B11:D${END}`, like: '=2*PI()*SQRT($A11/B$10)',
        mistakes: [{ like: '=2*PI()*SQRT($A11/$B$10)', say: 'Every column uses the Moon’s g, because `$B$10` also locks the column. Use `B$10`.' }],
      })),
      hints: [
        'The formula is the same as before, with the length in `A11` and g in `B10`.',
        'Put `$` before the part to lock: the letter A for the length, and the number 10 for g.',
        `Type \`=2*PI()*SQRT($A11/B$10)\` in \`B11\`. Fill right to \`D11\`, then fill \`B11:D11\` down to row ${END}.`,
      ],
      solve: (session) => {
        enter(session, { B11: '=2*PI()*SQRT($A11/B$10)' });
        fillRight(session, 'B11', 'D');
        fillDown(session, 'B11:D11', END);
      },
    },
  ],
  closing: ['Put constants in labelled cells. Use `$` for any reference that should not change when you copy the formula.'],
};
