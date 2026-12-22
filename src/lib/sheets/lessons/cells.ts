import { cellKey } from '../address.ts';
import { enter, fillDown, lessonWorkbook, showDecimals } from './build.ts';
import { all, decimals, formulas, heading, numbers, stopsBefore } from './checks.ts';
import { LENGTHS, SWINGS, TIMES } from './data.ts';
import type { Lesson } from './types.ts';

const LAST = LENGTHS.length + 1;
const [, SECOND] = TIMES;
/** The first two digits the wrong way round, a common slip when copying. */
const SLIP = Number(String(SECOND).replace(/^(\d)(\d)/, '$2$1'));
/** Below the table, with an empty row between. */
const MEAN = LAST + 2;
const G_FORMULA = '=4*PI()^2*A2/C2^2';
const PLACES = 2;

export const cells: Lesson = {
  id: 'cells',
  title: 'Cells and formulas',
  summary: 'Enter data, write a formula, copy it down a column, and average the results.',
  minutes: 8,
  workbook: () => {
    const given = LENGTHS.slice(0, -1).flatMap((length, i) => [[`A${i + 2}`, length], [`B${i + 2}`, i === 1 ? SLIP : TIMES[i]]]);
    const workbook = lessonWorkbook('Cells and formulas', {
      A1: 'Length (m)', B1: `Time for ${SWINGS} swings (s)`, D1: 'g (m/s²)', ...Object.fromEntries(given),
      [`C${MEAN}`]: 'Average',
    }, { headings: [1], widths: { A: 115, B: 165 } });
    const [{ cells: map }] = workbook.sheets;
    // 9 would hide that the stopwatch reads to a hundredth.
    for (const [key, cell] of map) if (typeof cell.v === 'number' && !LENGTHS.includes(cell.v)) map.set(key, { ...cell, style: { numberFormat: '0.00' } });
    map.set(cellKey(MEAN - 1, 3), { style: { numberFormat: '0.00' } });
    return workbook;
  },
  steps: [
    {
      id: 'reading',
      title: 'Enter the last reading',
      body: [
        `This table has the time for ${SWINGS} swings of a pendulum at different lengths. You will use it to calculate g.`,
        `The last length was 1 m, and ${SWINGS} swings took ${TIMES.at(-1)} s. Click \`A${LAST}\` (column A, row ${LAST}), type \`1\` and press [[Tab]]. Then type \`${TIMES.at(-1)}\` and press [[Enter]].`,
        'Type only the numbers. The units are in the headings.',
      ],
      target: { cells: `A${LAST}:B${LAST}` },
      check: numbers({ [`A${LAST}`]: 1, [`B${LAST}`]: TIMES.at(-1)! }),
      hints: [
        'Use the first empty row of the table.',
        `Click \`A${LAST}\` once and start typing. Typing replaces what is in the cell.`,
        `Type \`1\` in \`A${LAST}\` and \`${TIMES.at(-1)}\` in \`B${LAST}\`.`,
      ],
      solve: (session) => enter(session, { [`A${LAST}`]: 1, [`B${LAST}`]: TIMES.at(-1)! }),
    },
    {
      id: 'heading',
      title: 'Add a heading',
      body: ['Column C will hold the period, the time for one swing. Type a heading with its unit in `C1`.'],
      target: { cells: 'C1' },
      check: heading('C1', /period|one swing|\bT\b/i, /^s(ec(ond)?s?)?$/i, 'Period (s)'),
      hints: [
        'Follow the style of the other headings.',
        'Write the quantity, then the unit in brackets. The period is in seconds.',
        'Type `Period (s)` in `C1`.',
      ],
      solve: (session) => enter(session, { C1: 'Period (s)' }),
    },
    {
      id: 'formula',
      title: 'Write a formula',
      body: [
        `The period is the time divided by ${SWINGS}. In \`C2\`, type \`=\`, click \`B2\`, type \`/${SWINGS}\`, and press [[Enter]].`,
        'Every formula starts with `=`. Use `*` to multiply and `/` to divide.',
      ],
      target: { cells: 'B2:C2' },
      check: formulas({
        cells: 'C2', like: `=B2/${SWINGS}`,
        mistakes: [
          { like: `=B2*${SWINGS}`, say: 'Divide with `/` instead of multiplying.' },
          { like: `=A2/${SWINGS}`, say: '`A2` is the length. Use the time, in `B2`.' },
        ],
        wrong: `\`C2\` should be the time in \`B2\` divided by ${SWINGS}.`,
      }),
      hints: [
        'Refer to the cell that holds the time. Do not type the time itself.',
        'After you type `=`, click a cell to add its address to the formula. You can also type the address.',
        `Type \`=B2/${SWINGS}\` in \`C2\`.`,
      ],
      solve: (session) => enter(session, { C2: `=B2/${SWINGS}` }),
      after: 'The cell shows the result. Click it to see the formula in the formula bar, above the sheet.',
    },
    {
      id: 'drag',
      title: 'Drag to copy a formula',
      body: [`Click \`C2\`. Drag the fill handle, the dot at its bottom right corner, down to \`C${LAST}\`.`],
      target: { cells: `C2:C${LAST}` },
      check: all(stopsBefore(`C${LAST + 1}`), formulas({ cells: `C2:C${LAST}`, like: `=B2/${SWINGS}` })),
      hints: [
        'Start on the dot. Dragging from the middle of the cell only selects cells.',
        `Move over the dot until the pointer becomes a cross. Hold the mouse button, move to \`C${LAST}\`, and release.`,
        `Fill \`=B2/${SWINGS}\` from \`C2\` down to \`C${LAST}\`.`,
      ],
      solve: (session) => {
        enter(session, { C2: `=B2/${SWINGS}` });
        fillDown(session, 'C2', LAST);
      },
      after: `Click \`C${LAST}\`. Its formula is \`=B${LAST}/${SWINGS}\`. The row number changes as you copy down, so each row uses its own time.`,
    },
    {
      id: 'correct',
      title: 'Correct a reading',
      body: [`The period should increase with length, but row 3 is too high. \`B3\` was entered as ${SLIP} instead of ${SECOND}. Type \`${SECOND}\` in \`B3\` and watch \`C3\`.`],
      target: { cells: 'B3:C3' },
      check: numbers({ B3: SECOND }),
      hints: [
        'Change the time, not the formula.',
        'Click `B3`, type the new number, and press [[Enter]].',
        `Type \`${SECOND}\` in \`B3\`.`,
      ],
      solve: (session) => enter(session, { B3: SECOND }),
      after: '`C3` updated because its formula refers to `B3`.',
    },
    {
      id: 'gravity',
      title: 'Calculate g',
      body: [
        'For a pendulum, g = 4π²L / T². In `D2`, calculate g from the length and period in row 2.',
        'Type `^2` for a square and `PI()` for π.',
      ],
      target: { cells: 'D2' },
      check: formulas({
        cells: 'D2', like: G_FORMULA,
        mistakes: [
          { like: '=4*PI()^2*A2/C2', say: 'The period is not squared. Write `C2^2`.' },
          { like: '=4*PI()^2*A2/C2*C2', say: '`/C2*C2` divides, then multiplies. Write `/C2^2`.' },
          { like: '=4*PI()*A2/C2^2', say: 'π is not squared. Write `PI()^2`.' },
          { like: '=(4*PI())^2*A2/C2^2', say: 'Square only π, not the 4. Write `4*PI()^2`.' },
          { like: '=4*PI()^2*A2/B2^2', say: `\`B2\` is the time for ${SWINGS} swings. Use the period, in \`C2\`.` },
          { like: '=4*PI()^2*C2^2/A2', say: 'The fraction is upside down. Divide the length by the period squared.' },
        ],
        wrong: '`D2` does not match 4π²L / T². Check each part: 4, π squared, length, period squared.',
      }),
      hints: [
        'L is in `A2` and T is in `C2`.',
        'Type `*` for every multiplication, and divide by `C2^2`.',
        `Type \`${G_FORMULA}\` in \`D2\`.`,
      ],
      solve: (session) => enter(session, { D2: G_FORMULA }),
    },
    {
      id: 'double',
      title: 'Double-click to copy a formula',
      body: ['Click `D2`, then double-click its fill handle. The formula fills down to the last row of data.'],
      target: { cells: `D2:D${LAST}` },
      check: all(stopsBefore(`D${LAST + 1}`), formulas({ cells: `D2:D${LAST}`, like: G_FORMULA })),
      hints: [
        'Double-click the dot, not the cell. If the cell opens for editing, press [[Escape]].',
        'Click `D2`, move over the dot until the pointer becomes a cross, and double-click.',
        `Fill \`D2\` down to \`D${LAST}\`. Dragging also works.`,
      ],
      solve: (session) => {
        enter(session, { D2: G_FORMULA });
        fillDown(session, 'D2', LAST);
      },
    },
    {
      id: 'decimals',
      title: 'Show fewer decimals',
      body: [`Select \`D2:D${LAST}\` by dragging over the cells. Click Decrease decimal places in the toolbar until ${PLACES} decimals are left.`],
      target: { cells: `D2:D${LAST}`, action: 'fewerDecimals', path: [] },
      check: all(formulas({ cells: `D2:D${LAST}`, like: G_FORMULA }), decimals(`D2:D${LAST}`, PLACES)),
      hints: [
        'Select all five cells first.',
        'The button shows .0 with an arrow and is marked in the toolbar. If you go too far, use the button beside it.',
        '`D2` should show `9.75`.',
      ],
      solve: (session) => showDecimals(session, `D2:D${LAST}`, PLACES),
      after: 'This changes only the display. Calculations still use every digit.',
    },
    {
      id: 'average',
      title: 'Average the results',
      body: [`In \`D${MEAN}\`, type \`=AVERAGE(\`, drag over the five values of g, type \`)\`, and press [[Enter]].`],
      target: { cells: `D${MEAN}` },
      check: formulas({
        cells: `D${MEAN}`, like: `=AVERAGE(D2:D${LAST})`,
        mistakes: [
          { like: `=SUM(D2:D${LAST})`, say: '`SUM` only adds the values. Use `AVERAGE`.' },
          { like: `=AVERAGE(C2:C${LAST})`, say: 'Column C holds the periods. The values of g are in column D.' },
        ],
        wrong: `\`D${MEAN}\` should be the average of \`D2\` to \`D${LAST}\`.`,
      }),
      hints: [
        'Put the cells to average between the brackets.',
        `After \`=AVERAGE(\`, drag from \`D2\` to \`D${LAST}\`. \`D2:D${LAST}\` means all cells from \`D2\` to \`D${LAST}\`.`,
        `Type \`=AVERAGE(D2:D${LAST})\` in \`D${MEAN}\`.`,
      ],
      solve: (session) => enter(session, { [`D${MEAN}`]: `=AVERAGE(D2:D${LAST})` }),
      after: 'The accepted value is 9.81 m/s².',
    },
  ],
  closing: ['You can now enter data, write formulas, copy them down a column, and average the results.'],
};
