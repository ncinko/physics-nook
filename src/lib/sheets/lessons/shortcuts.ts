import { enter, fillDown, lessonWorkbook, pick } from './build.ts';
import { all, filled, formulas, selected, stopsBefore, typedNumbers } from './checks.ts';
import { ANGLES, ANGLE_STEP } from './data.ts';
import type { Check, Lesson } from './types.ts';

const LAST = ANGLES.length + 1;
const END = (ANGLES.length - 1) * ANGLE_STEP;

export const shortcuts: Lesson = {
  id: 'shortcuts',
  title: 'Shortcuts for long tables',
  summary: 'Fill a time column, select and fill with the keyboard, and paste values only.',
  minutes: 4,
  workbook: () => lessonWorkbook('Shortcuts for long tables', {
    A1: 'Time (s)', B1: 'Angle (deg)', C1: 'Angle (rad)', A2: 0, A3: ANGLE_STEP,
    ...Object.fromEntries(ANGLES.map((angle, i) => [`B${i + 2}`, angle])),
  }, { headings: [1], formats: { [`A2:A${LAST}`]: '0.00', [`B2:B${LAST}`]: '0.0' }, widths: { E: 110 } }),
  steps: [
    {
      id: 'series',
      title: 'Fill a series of numbers',
      body: [
        `Column B has ${ANGLES.length} angles of a swinging pendulum, measured every ${ANGLE_STEP} s. Fill in the times.`,
        'Select `A2:A3`, then double-click the fill handle. The sheet continues the pattern of the two numbers.',
      ],
      target: { cells: 'A2:A3' },
      check: all(stopsBefore(`A${LAST + 1}`), evenTimes()),
      hints: [
        'Select both cells. The sheet needs two numbers to find the step.',
        'Drag from `A2` to `A3`, then double-click the dot at the bottom right corner of `A3`.',
        `Fill column A down to ${END} in \`A${LAST}\`.`,
      ],
      solve: (session) => {
        enter(session, { A2: 0, A3: ANGLE_STEP });
        fillDown(session, 'A2:A3', LAST);
      },
    },
    {
      id: 'select',
      title: 'Select a column of data',
      body: ['Click `B2` and press [[extendJumpDown]] to select every angle.'],
      target: { cells: 'B2' },
      check: selected(`B2:B${LAST}`),
      hints: [
        'Hold all the keys together, then press the down arrow once.',
        'Start in `B2`, not `B1`, to leave out the heading.',
        `Click \`B2\` and press [[extendJumpDown]]. The name box at the top left should show \`B2:B${LAST}\`.`,
      ],
      solve: (session) => pick(session, `B2:B${LAST}`),
      after: 'Without Shift, [[jumpDown]] moves to the last value and [[sheetStart]] returns to `A1`. The bottom right corner shows the sum of the selected cells. Click it for the average and count.',
    },
    {
      id: 'fill',
      title: 'Fill down with the keyboard',
      body: [
        'In `C2`, type `=RADIANS(B2)` to convert the angle to radians.',
        `Click the name box at the top left, type \`C2:C${LAST}\` and press [[Enter]] to select those cells. Then press [[fillDown]].`,
      ],
      target: { cells: `C2:C${LAST}` },
      check: all(stopsBefore(`C${LAST + 1}`), formulas({
        cells: `C2:C${LAST}`, like: '=RADIANS(B2)',
        mistakes: [
          { like: '=DEGREES(B2)', say: '`DEGREES` converts from radians to degrees. Use `RADIANS`.' },
          { like: '=RADIANS(A2)', say: '`A2` is the time. The angle is in `B2`.' },
        ],
      })),
      hints: [
        'Fill down copies the top cell of the selection into the cells below it.',
        `Enter the formula first. Then select \`C2\` to \`C${LAST}\`.`,
        `With \`=RADIANS(B2)\` in \`C2\`, select \`C2:C${LAST}\` and press [[fillDown]].`,
      ],
      solve: (session) => {
        enter(session, { C2: '=RADIANS(B2)' });
        pick(session, `C2:C${LAST}`);
        session.fillToward('down');
      },
    },
    {
      id: 'values',
      title: 'Paste values only',
      body: [
        'Click `C1`, press [[extendJumpDown]], and copy with [[Mod+KeyC]]. Click `E1` and press [[pasteValues]].',
        'This pastes the results without the formulas.',
      ],
      target: { cells: 'E1' },
      check: all(filled('E1'), typedNumbers(`E2:E${LAST}`, (i) => (ANGLES[i] * Math.PI) / 180, (name, _value, formula) => (formula
        ? `\`${name}\` holds the formula \`${formula}\`. Its reference moved to the wrong column. Press [[undo]] and paste with [[pasteValues]].`
        : `\`${name}\` does not match column C. Copy \`C1:C${LAST}\`, click \`E1\`, and paste.`))),
      hints: [
        'Copy as usual, then use the shortcut for pasting values.',
        'You can also use Edit > Paste special > Values only.',
        `Copy \`C1:C${LAST}\`, click \`E1\`, and press [[pasteValues]].`,
      ],
      solve: (session) => {
        pick(session, `C1:C${LAST}`);
        session.copy(false);
        pick(session, 'E1');
        session.pasteClip('values');
      },
      after: 'Pasted values do not update when the angles in column B change.',
    },
  ],
  closing: ['These shortcuts also work in Google Sheets and Excel. Press [[shortcuts]] for the full list.'],
};

/** The times, in even steps. */
function evenTimes(): Check {
  return typedNumbers(`A2:A${LAST}`, (i) => Number((i * ANGLE_STEP).toFixed(2)), (name, value, formula) => (formula
    ? 'Fill in numbers, not a formula: select `A2:A3` and double-click the fill handle.'
    : value === ANGLE_STEP || value === 0
      ? `\`${name}\` is a copy of the cell above, because only one cell was selected. Press [[undo]], select \`A2:A3\`, and fill again.`
      : `\`${name}\` does not fit the pattern. The times increase in steps of ${ANGLE_STEP}.`));
}
