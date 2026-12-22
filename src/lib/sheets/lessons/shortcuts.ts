import { enter, fillDown, lessonWorkbook, pick } from './build.ts';
import { all, did, filled, formulas, selected, stopsBefore, typedNumbers } from './checks.ts';
import { ANGLES, ANGLE_STEP } from './pendulum.ts';
import type { Check, Lesson } from './types.ts';

const LAST = ANGLES.length + 1;
const END = (ANGLES.length - 1) * ANGLE_STEP;

export const shortcuts: Lesson = {
  id: 'shortcuts',
  title: 'Shortcuts for long tables',
  summary: 'Fill a time column, jump and select with the keyboard, fill down, undo, and paste values only.',
  minutes: 7,
  workbook: () => lessonWorkbook('Shortcuts for long tables', {
    A1: 'Time (s)', B1: 'Angle (deg)', C1: 'Angle (rad)', A2: 0, A3: ANGLE_STEP,
    ...Object.fromEntries(ANGLES.map((angle, i) => [`B${i + 2}`, angle])),
  }, { headings: [1], formats: { [`A2:A${LAST}`]: '0.00', [`B2:B${LAST}`]: '0.0' }, widths: { E: 110 } }),
  steps: [
    {
      id: 'welcome',
      title: `${ANGLES.length} readings`,
      body: [
        `A sensor recorded the angle of a swinging pendulum every ${ANGLE_STEP} s for ${END} s. The data is simulated.`,
        `Scrolling and dragging through ${ANGLES.length} rows is slow, and real runs have thousands. This lesson does the same jobs with a few keys.`,
      ],
      target: { cells: 'A1:C4' },
    },
    {
      id: 'series',
      title: 'Continue a pattern',
      body: [
        `Only the first two times are filled in. Drag over \`A2:A3\` to select both. Then double-click the fill handle, the dot at the corner of the selection.`,
        `The sheet takes the step from the two numbers and carries it on: 0, ${ANGLE_STEP}, ${2 * ANGLE_STEP} and so on.`,
      ],
      target: { cells: 'A2:A3' },
      check: all(
        stopsBefore(`A${LAST + 1}`),
        evenTimes(),
      ),
      hints: [
        'One number is not a pattern. The sheet needs two to see the step.',
        'Select `A2` and `A3` together, move onto the dot at the bottom right of `A3`, and double-click.',
        `Column A then runs from 0 to ${END} in \`A${LAST}\`.`,
      ],
      solve: (session) => {
        enter(session, { A2: 0, A3: ANGLE_STEP });
        fillDown(session, 'A2:A3', LAST);
      },
      after: 'This also works for names with a number, such as Trial 1. From a single number, the sheet makes copies instead.',
    },
    {
      id: 'jump',
      title: 'Jump to the end',
      body: [`Click \`B2\`, then press [[jumpDown]]. You land on the last reading, in \`B${LAST}\`.`],
      target: { cells: 'B2' },
      check: selected(`B${LAST}`),
      hints: [
        'The arrow keys move one cell. With one more key held down, they go as far as the data does.',
        'Click `B2`. Hold the first key, press the down arrow once, and let go of both.',
        `Press [[jumpDown]] in \`B2\`.`,
      ],
      solve: (session) => pick(session, `B${LAST}`),
      after: 'The other arrows work the same way, and [[sheetStart]] takes you back to `A1`. A jump stops at the first gap, so it also finds missing readings.',
    },
    {
      id: 'select',
      title: 'Select a whole column of data',
      body: [`Add Shift to select on the way. Click \`B2\`, or go back to it with [[sheetStart]] and the arrow keys, and press [[extendJumpDown]].`],
      target: { cells: 'B2' },
      check: selected(`B2:B${LAST}`),
      hints: [
        'It is the same jump, with Shift held down as well.',
        'Start in `B2`, not `B1`, so that the heading stays out.',
        `Click \`B2\` and press [[extendJumpDown]]. The box at the top left then says \`B2:B${LAST}\`.`,
      ],
      solve: (session) => pick(session, `B2:B${LAST}`),
      after: 'Look at the bottom right corner: the sheet adds up whatever you select. Click the sum to see the average, the smallest and largest value, and the count.',
    },
    {
      id: 'fill',
      title: 'Fill down with the keyboard',
      body: [
        'Formulas with sines need angles in radians. In `C2`, type `=RADIANS(B2)` and press [[Enter]].',
        `Then click the name box at the top left, the one that shows the address. Type \`C2:C${LAST}\` and press [[Enter]] to select those cells. Press [[fillDown]].`,
      ],
      target: { cells: `C2:C${LAST}` },
      check: all(stopsBefore(`C${LAST + 1}`), formulas({
        cells: `C2:C${LAST}`, like: '=RADIANS(B2)',
        mistakes: [
          { like: '=DEGREES(B2)', say: '`DEGREES` converts the other way, from radians to degrees. Use `RADIANS`.' },
          { like: '=RADIANS(A2)', say: '`A2` is the time. The angle is in `B2`.' },
        ],
      })),
      hints: [
        'Fill down copies the top cell of the selection into the cells below it.',
        `After typing the formula, the selection must begin at \`C2\` and reach \`C${LAST}\`. The name box selects it without scrolling.`,
        `With \`=RADIANS(B2)\` in \`C2\`, select \`C2:C${LAST}\` and press [[fillDown]].`,
      ],
      solve: (session) => {
        enter(session, { C2: '=RADIANS(B2)' });
        pick(session, `C2:C${LAST}`);
        session.fillToward('down');
      },
      after: 'Double-clicking the fill handle gives the same result here. The keys also work when there is no column beside it to follow.',
    },
    {
      id: 'undo',
      title: 'Make a mistake, and take it back',
      body: [
        `Select all the angles in \`B2:B${LAST}\` again and press [[Delete]]. The readings are gone, and column C turns to zeros.`,
        'Now press [[undo]].',
      ],
      target: { cells: `B2:B${LAST}` },
      check: all(
        did('command', 'clear'), did('command', 'undo'),
        typedNumbers(`B2:B${LAST}`, (i) => ANGLES[i], () => 'The readings are not back yet. Press [[undo]] until they are.'),
      ),
      hints: [
        'It is safe to try. Every step can be taken back.',
        'Click `B2`, press [[extendJumpDown]], then [[Delete]], then [[undo]].',
        'Press [[undo]] until column B is full again.',
      ],
      solve: (session) => {
        pick(session, `B2:B${LAST}`);
        session.clearSelection();
        session.undo();
      },
      after: 'Undo goes back many steps, and [[redo]] goes forward again. So try things out: a sheet is hard to break for good.',
    },
    {
      id: 'values',
      title: 'Paste the results, not the formulas',
      body: [
        `Click \`C1\`, press [[extendJumpDown]] and copy with [[Mod+KeyC]]. Then click \`E1\` and press [[pasteValues]].`,
        'A normal paste would copy the formulas, and their references would move along with them.',
      ],
      target: { cells: 'E1' },
      check: all(filled('E1'), typedNumbers(`E2:E${LAST}`, (i) => (ANGLES[i] * Math.PI) / 180, (name, _value, formula) => (formula
        ? `\`${name}\` holds the formula \`${formula}\`. Its reference moved, so it reads the wrong column. Press [[undo]] and paste with [[pasteValues]].`
        : `\`${name}\` does not match column C. Copy \`C1:C${LAST}\`, click \`E1\`, and paste.`))),
      hints: [
        'Copy as usual. Only the paste is different.',
        'Paste special in the Edit menu has the same command, called Values only.',
        `Copy \`C1:C${LAST}\`, click \`E1\`, and press [[pasteValues]].`,
      ],
      solve: (session) => {
        pick(session, `C1:C${LAST}`);
        session.copy(false);
        pick(session, 'E1');
        session.pasteClip('values');
      },
      after: 'Column E now holds plain numbers. They stay as they are when a reading changes, which is useful for keeping a result, and a trap if you forget it.',
    },
  ],
  closing: [
    'The same keys work in Google Sheets and Excel. Press [[shortcuts]] here for the full list.',
    'You do not need to learn them all. Jumping, selecting to the end, filling down and undo save the most time.',
  ],
};

/** The times, in even steps. */
function evenTimes(): Check {
  return typedNumbers(`A2:A${LAST}`, (i) => Number((i * ANGLE_STEP).toFixed(2)), (name, value, formula) => (formula
    ? 'Fill in numbers here, not a formula: select `A2:A3` and double-click the fill handle.'
    : value === ANGLE_STEP || value === 0
      ? `\`${name}\` is a copy of the cell above, because only one cell was selected. Press [[undo]], select \`A2:A3\` together, and fill again.`
      : `\`${name}\` does not fit the pattern. The times go up in steps of ${ANGLE_STEP}.`));
}
