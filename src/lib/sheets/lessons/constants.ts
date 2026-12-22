import { enter, fillDown, fillRight, lessonWorkbook, pick } from './build.ts';
import { all, filled, formulas, mentions, named, numbers, stopsBefore } from './checks.ts';
import { G, LENGTHS, PERIODS } from './pendulum.ts';
import type { Lesson } from './types.ts';

const LAST = LENGTHS.length + 1;
const MOON = 1.62;
const WORLDS = { Moon: MOON, Mars: 3.71, Earth: G };
/** The second table: g along row 10, lengths down from row 11. */
const PLANS = [0.25, 0.5, 1];
const END = 10 + PLANS.length;
const MISTAKES = (g: string) => [
  { like: `=2*PI()*SQRT(${g}/A2)`, say: 'That is upside down. The length goes on top, and g below it.' },
  { like: `=2*PI()*SQRT(A2)/${g}`, say: 'g belongs under the root as well. Close the bracket of `SQRT` after it.' },
  { like: `=2*PI()*A2/${g}`, say: 'The square root is missing. Write `SQRT(…)` around the division.' },
  { like: `=SQRT(A2/${g})`, say: 'The `2*PI()*` in front of the root is missing.' },
];

export const constants: Lesson = {
  id: 'constants',
  title: 'Constants and $',
  summary: 'Keep g in one cell, fix a reference with $ and F4, and give a cell a name.',
  minutes: 9,
  workbook: () => lessonWorkbook('Constants and $', {
    A1: 'Length (m)', B1: 'Measured period (s)', C1: 'Predicted period (s)', E1: 'g (m/s²)',
    ...Object.fromEntries(LENGTHS.flatMap((length, i) => [[`A${i + 2}`, length], [`B${i + 2}`, PERIODS[i]]])),
    ...Object.fromEntries(Object.entries(WORLDS).flatMap(([name, g], i) => [[`${'BCD'[i]}9`, name], [`${'BCD'[i]}10`, g]])),
    A10: 'Length (m) \\ g (m/s²)', ...Object.fromEntries(PLANS.map((length, i) => [`A${11 + i}`, length])),
  }, { headings: [1, 9], formats: { [`B2:C${LAST}`]: '0.000', [`B11:D${END}`]: '0.00' }, widths: { A: 145, B: 145, C: 145 } }),
  steps: [
    {
      id: 'welcome',
      title: 'Theory beside the data',
      body: [
        'Columns A and B hold the measured periods of a pendulum. The data is simulated. Theory predicts T = 2π√(L/g) for small swings.',
        'You will put the prediction in column C. Every row needs its own length but the same g, and that difference is what this lesson is about.',
      ],
      target: { cells: `A1:C${LAST}` },
    },
    {
      id: 'constant',
      title: 'Give g its own cell',
      body: [`Type \`${G}\` in \`F1\`, next to its label.`, 'A number that many formulas share belongs in one labelled cell. Anyone can then see which value was used, and change it in one place.'],
      target: { cells: 'F1' },
      check: numbers({ F1: G }),
      hints: ['The label in `E1` already has the unit.', 'Click `F1`, type the number without a unit, and press [[Enter]].', `Type \`${G}\` in \`F1\`.`],
      solve: (session) => enter(session, { F1: G }),
    },
    {
      id: 'predict',
      title: 'Predict the first period',
      body: ['In `C2`, write the formula for 2π√(L/g). Take the length from `A2` and g from `F1`.', '`SQRT(…)` takes a square root, and π is `PI()`.'],
      target: { cells: 'C2' },
      check: formulas({ cells: 'C2', like: '=2*PI()*SQRT(A2/F1)', mistakes: MISTAKES('F1'), wrong: '`C2` does not match 2π√(L/g) yet. The whole division goes inside the brackets of `SQRT`.' }),
      hints: ['Build it from left to right: 2, π, then the root of a division.', 'Inside `SQRT(…)` goes the length divided by g.', 'Type `=2*PI()*SQRT(A2/F1)` in `C2`.'],
      solve: (session) => enter(session, { C2: '=2*PI()*SQRT(A2/F1)' }),
      after: 'It should be close to the measured value beside it.',
    },
    {
      id: 'break',
      title: 'Copy it down',
      body: ['Double-click the fill handle of `C2`, the dot at its corner, to copy the formula down. Then look at what comes out.'],
      target: { cells: `C2:C${LAST}` },
      check: filled('C3'),
      hints: ['It is the same double-click as in the first lesson.', 'Click `C2`, move onto the dot at its corner, and double-click.', `Dragging the dot down to \`C${LAST}\` does the same.`],
      solve: (session) => fillDown(session, 'C2', LAST),
      after: 'If you see `#DIV/0!`, that is expected. Click `C3`: the row numbers moved along in both references. `A3` is right, but `F2` is empty, and dividing by an empty cell is dividing by zero.',
    },
    {
      id: 'dollar',
      title: 'Fix the reference with $',
      body: [
        'Double-click `C2` to edit it, and put the cursor on `F1`. Press [[F4]] once: it becomes `$F$1`. Press [[Enter]] and fill down again.',
        'A `$` keeps the part after it from moving. `$F$1` stays on `F1` wherever you copy it.',
      ],
      target: { cells: `C2:C${LAST}` },
      check: all(stopsBefore(`C${LAST + 1}`), formulas({ cells: `C2:C${LAST}`, like: '=2*PI()*SQRT(A2/$F$1)', mistakes: MISTAKES('$F$1') })),
      hints: [
        'Only g has to stay put. The length should still move from row to row.',
        'You can also type the dollar signs. Change `C2` first, then copy it over the broken cells.',
        `Make \`C2\` read \`=2*PI()*SQRT(A2/$F$1)\` and fill it down to \`C${LAST}\`.`,
      ],
      solve: (session) => {
        enter(session, { C2: '=2*PI()*SQRT(A2/$F$1)' });
        fillDown(session, 'C2', LAST);
      },
      after: 'Every row now uses its own length and the same g. The predictions follow the measured periods closely.',
    },
    {
      id: 'moon',
      title: 'Take the pendulum to the Moon',
      body: [`Change \`F1\` to \`${MOON}\`, the value of g on the Moon, and watch column C.`],
      target: { cells: 'F1' },
      check: numbers({ F1: MOON }),
      hints: ['One cell is enough.', 'Click `F1`, type the new value, and press [[Enter]].', `Type \`${MOON}\` in \`F1\`.`],
      solve: (session) => enter(session, { F1: MOON }),
      after: `Every period became about ${Math.sqrt(G / MOON).toFixed(1)} times longer. With g typed into each formula, you would have had to edit all of them.`,
    },
    {
      id: 'name',
      title: 'Give the cell a name',
      body: [
        `Put \`${G}\` back in \`F1\`. Then select \`F1\`, click the name box at the top left, type \`g\` and press [[Enter]].`,
        'From now on `g` means that cell, in any formula of this spreadsheet.',
      ],
      target: { cells: 'F1' },
      check: all(numbers({ F1: G }), named('g', 'F1')),
      hints: [
        'The name box shows the address of the selected cell. Typing a new word there gives the cell that name.',
        'After typing the number and pressing [[Enter]], the selection has moved down. Click `F1` again before you name it.',
        `\`F1\` holds \`${G}\`, and the name box says \`g\` when \`F1\` is selected.`,
      ],
      solve: (session) => {
        enter(session, { F1: G });
        pick(session, 'F1');
        session.defineName('g');
      },
    },
    {
      id: 'use',
      title: 'Use the name',
      body: [`Change \`C2\` to \`=2*PI()*SQRT(A2/g)\` and fill it down to \`C${LAST}\`.`],
      target: { cells: `C2:C${LAST}` },
      check: all(formulas({ cells: `C2:C${LAST}`, like: '=2*PI()*SQRT(A2/$F$1)', mistakes: MISTAKES('$F$1') }), mentions(`C2:C${LAST}`, 'g', 'The numbers are right, but some of these formulas still use the address. Write `g` in place of `$F$1`, and fill down.')),
      hints: ['Replace the address by the name. Nothing else changes.', 'Edit `C2`, then double-click its fill handle.', `\`C2\` to \`C${LAST}\` each read \`SQRT(A…/g)\`, with the row's own length.`],
      solve: (session) => {
        enter(session, { C2: '=2*PI()*SQRT(A2/g)' });
        fillDown(session, 'C2', LAST);
      },
      after: 'A name needs no `$`, because it never moves. It also reads like the equation in your textbook.',
    },
    {
      id: 'mixed',
      title: 'Fix only the row, or only the column',
      body: [
        'The second table asks for the period of three lengths on three worlds. One formula in `B11` can fill all of it.',
        'Going right, the length must stay in column A: `$A11`. Going down, g must stay in row 10: `B$10`. [[F4]] goes through these forms, one press at a time.',
        `Write the formula in \`B11\`, drag its fill handle right to \`D11\`, and then drag the handle of those three cells down to row ${END}.`,
      ],
      target: { cells: `B11:D${END}` },
      check: all(stopsBefore(`B${END + 1}`), formulas({
        cells: `B11:D${END}`, like: '=2*PI()*SQRT($A11/B$10)',
        mistakes: [{ like: '=2*PI()*SQRT($A11/$B$10)', say: 'Every column uses the Moon’s g. `$B$10` fixes the column too. It should be `B$10`, so that the column can move.' }],
      })),
      hints: [
        'Ask for each reference: which part may move when I copy to the right, and which when I copy down?',
        'The `$` goes in front of the part that must stay: the letter A for the lengths, the number 10 for g.',
        `Type \`=2*PI()*SQRT($A11/B$10)\` in \`B11\`. Fill it right to \`D11\`, then fill \`B11:D11\` down to row ${END}.`,
      ],
      solve: (session) => {
        enter(session, { B11: '=2*PI()*SQRT($A11/B$10)' });
        fillRight(session, 'B11', 'D');
        fillDown(session, 'B11:D11', END);
      },
      after: 'One formula, nine results. Tables of two variables come up often, such as the range of a projectile for several angles and speeds.',
    },
  ],
  closing: [
    'Before you copy a formula, ask of each reference: should it move? If not, press [[F4]].',
    'Constants go in labelled cells. Then a sheet shows its assumptions, and you can change them.',
  ],
};
