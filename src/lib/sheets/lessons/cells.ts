import { cellKey } from '../address.ts';
import { enter, fillDown, lessonWorkbook, pick } from './build.ts';
import { all, decimals, formulas, heading, numbers, stopsBefore } from './checks.ts';
import { LENGTHS, SWINGS, TIMES } from './pendulum.ts';
import { stepDecimals } from '../formatting.ts';
import type { Session } from '../session.ts';
import type { Lesson } from './types.ts';

const LAST = LENGTHS.length + 1;
const [, SECOND] = TIMES;
/** The first two digits the wrong way round, a common slip when copying. */
const SLIP = Number(String(SECOND).replace(/^(\d)(\d)/, '$2$1'));
/** Below the table, with an empty row between. */
const MEAN = LAST + 2;
const G = '=4*PI()^2*A2/C2^2';
const PLACES = 2;

const placesShown = (session: Session): number => session.shownAt(session.selection.active.row, session.selection.active.col).split('.')[1]?.length ?? 0;

export const cells: Lesson = {
  id: 'cells',
  title: 'Cells and formulas',
  summary: 'Enter readings, write a formula, copy it down a column, and average the results.',
  minutes: 10,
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
      id: 'welcome',
      title: 'A pendulum on a string',
      body: [
        `Someone timed ${SWINGS} full swings of a pendulum at different lengths. The data is simulated, with the scatter a hand-held stopwatch gives.`,
        'You will finish the table and work out g from it. Each cell has an address: its column letter, then its row number. `B2` is in column B, row 2.',
      ],
      target: { cells: `A1:B${LAST - 1}` },
    },
    {
      id: 'reading',
      title: 'Enter the last reading',
      body: [
        `The last length was 1 m, and ${SWINGS} swings took ${TIMES.at(-1)} s. Click \`A${LAST}\` and type \`1\`. Press [[Tab]] to go right, type \`${TIMES.at(-1)}\`, and press [[Enter]].`,
        'Type the numbers only. The units are already in the headings.',
      ],
      target: { cells: `A${LAST}:B${LAST}` },
      check: numbers({ [`A${LAST}`]: 1, [`B${LAST}`]: TIMES.at(-1)! }),
      hints: [
        'The next empty row of the table is the place.',
        `Click \`A${LAST}\` once. You can type straight away: what you type replaces what was in the cell.`,
        `\`1\` in \`A${LAST}\` and \`${TIMES.at(-1)}\` in \`B${LAST}\`.`,
      ],
      solve: (session) => enter(session, { [`A${LAST}`]: 1, [`B${LAST}`]: TIMES.at(-1)! }),
      after: 'Numbers line up on the right of their cells and text on the left. A number on the left is a warning that the sheet took it for text.',
    },
    {
      id: 'heading',
      title: 'Name the new column',
      body: ['Column C will hold the period: the time for one full swing. Give it a heading in `C1` with the quantity and its unit, like the other two.'],
      target: { cells: 'C1' },
      check: heading('C1', /period|one swing|\bT\b/i, /^s(ec(ond)?s?)?$/i, 'Period (s)'),
      hints: [
        'Look at how the first two headings are written.',
        'Write the quantity, then the unit in brackets. The period is a time in seconds.',
        'Type `Period (s)` in `C1`.',
      ],
      solve: (session) => enter(session, { C1: 'Period (s)' }),
    },
    {
      id: 'formula',
      title: 'Your first formula',
      body: [
        `The period is the time for ${SWINGS} swings divided by ${SWINGS}. In \`C2\`, write a formula that takes the time from \`B2\`.`,
        'A formula starts with `=`. Use `/` to divide and `*` to multiply.',
      ],
      target: { cells: 'C2' },
      check: formulas({
        cells: 'C2', like: `=B2/${SWINGS}`,
        mistakes: [
          { like: `=B2*${SWINGS}`, say: `That multiplies. One swing takes less time than ${SWINGS}, so divide with \`/\`.` },
          { like: `=A2/${SWINGS}`, say: '`A2` is the length. The time is one column further, in `B2`.' },
        ],
        wrong: `\`C2\` should be the time in \`B2\` divided by ${SWINGS}.`,
      }),
      hints: [
        'Do not work the number out yourself. Tell the cell where to find it.',
        `Type \`=\`, then the address of the time, then \`/${SWINGS}\`, and press [[Enter]].`,
        `Type \`=B2/${SWINGS}\` in \`C2\`.`,
      ],
      solve: (session) => enter(session, { C2: `=B2/${SWINGS}` }),
      after: 'The cell shows the result. Click it again and look at the formula bar above the sheet: that is where you see what a cell really holds.',
    },
    {
      id: 'point',
      title: 'Point instead of typing',
      body: [`Do the same for the next row, but let the mouse write the address. In \`C3\`, type \`=\`, click the time in \`B3\`, type \`/${SWINGS}\`, and press [[Enter]].`],
      target: { cells: 'B3:C3' },
      check: formulas({
        cells: 'C3', like: `=B3/${SWINGS}`,
        mistakes: [{ like: `=B2/${SWINGS}`, say: '`C3` uses the time from row 2. Each period needs the time from its own row, so point at `B3`.' }],
        wrong: `\`C3\` should be the time in \`B3\` divided by ${SWINGS}.`,
      }),
      hints: [
        'After `=`, a click on a cell writes its address.',
        `Double-click \`C3\` to change what is there, or just type a new formula over it. After \`=\`, click \`B3\`.`,
        `The formula is \`=B3/${SWINGS}\`.`,
      ],
      solve: (session) => enter(session, { C3: `=B3/${SWINGS}` }),
    },
    {
      id: 'drag',
      title: 'Copy a formula by dragging',
      body: [
        'The other rows need the same formula, each with its own time. Copy it instead of typing it again.',
        `Click \`C3\`. At its bottom right corner is a small dot, the fill handle. Drag it down to \`C${LAST}\` and let go.`,
      ],
      target: { cells: `C3:C${LAST}` },
      check: all(stopsBefore(`C${LAST + 1}`), formulas({ cells: `C3:C${LAST}`, like: `=B3/${SWINGS}` })),
      hints: [
        'Start on the dot itself. Dragging from the middle of the cell only selects cells.',
        `Over the dot the pointer turns into a cross. Hold the mouse button down there, move to \`C${LAST}\`, and let go.`,
        `Column C then holds \`=B3/${SWINGS}\`, \`=B4/${SWINGS}\` and so on, down to \`=B${LAST}/${SWINGS}\`.`,
      ],
      solve: (session) => {
        enter(session, { C3: `=B3/${SWINGS}` });
        fillDown(session, 'C3', LAST);
      },
      after: `Click \`C${LAST}\` and look at the formula bar. It says \`=B${LAST}/${SWINGS}\`: the row number moved along with the copy, so each period uses the time from its own row.`,
    },
    {
      id: 'correct',
      title: 'Correct a reading',
      body: [
        `Look down column C. A longer pendulum swings more slowly, so the period should grow from row to row. Row 3 is out of line, because \`B3\` says ${SLIP} s. The notebook says ${SECOND} s: two digits were swapped.`,
        `Type \`${SECOND}\` in \`B3\`, and watch \`C3\` as you press [[Enter]].`,
      ],
      target: { cells: 'B3:C3' },
      check: numbers({ B3: SECOND }),
      hints: [
        'Only the reading needs to change. Leave the formula alone.',
        'Click `B3` and type the new number. It replaces the old one.',
        `Type \`${SECOND}\` in \`B3\`.`,
      ],
      solve: (session) => enter(session, { B3: SECOND }),
      after: '`C3` followed by itself. That is why formulas point at cells: correct a reading once, and everything that depends on it is right again.',
    },
    {
      id: 'gravity',
      title: 'Work out g',
      body: [
        'For small swings, g = 4π²L / T², where L is the length and T the period. Put this in `D2`, with the length and period from row 2.',
        'Write powers with `^`, as in `C2^2`. For π, write `PI()` with its empty brackets.',
      ],
      target: { cells: 'D2' },
      check: formulas({
        cells: 'D2', like: G,
        mistakes: [
          { like: '=4*PI()^2*A2/C2', say: 'The period is not squared. Write `C2^2`.' },
          { like: '=4*PI()^2*A2/C2*C2', say: '`/C2*C2` divides and then multiplies again, from left to right. Write `/C2^2`, or put `C2*C2` in brackets.' },
          { like: '=4*PI()*A2/C2^2', say: 'π is not squared. Write `PI()^2`.' },
          { like: '=(4*PI())^2*A2/C2^2', say: 'The square belongs to π only, not to the 4. Write `4*PI()^2`.' },
          { like: '=4*PI()^2*A2/B2^2', say: `\`B2\` is the time for ${SWINGS} swings. The formula needs one period, from \`C2\`.` },
          { like: '=4*PI()^2*C2^2/A2', say: 'That is upside down. The length goes on top, and the period squared below it.' },
        ],
        wrong: '`D2` does not match 4π²L / T² yet. Go through it piece by piece: `4*`, π squared, `*` length, `/` period squared.',
      }),
      hints: [
        'Build it from left to right: 4, π squared, L, and divide by T squared.',
        'Every multiplication needs its own `*`. L is in `A2` and T is in `C2`.',
        'Type `=4*PI()^2*A2/C2^2`.',
      ],
      solve: (session) => enter(session, { D2: G }),
      after: 'That is close to the accepted 9.81 m/s². The other four lengths give four more results.',
    },
    {
      id: 'double',
      title: 'Copy it with a double-click',
      body: [
        'Dragging gets slow in a long table. There is a quicker way: click `D2`, then double-click its fill handle, the dot at the corner.',
        'The formula runs down as far as the column beside it has data.',
      ],
      target: { cells: `D2:D${LAST}` },
      check: all(stopsBefore(`D${LAST + 1}`), formulas({ cells: `D2:D${LAST}`, like: G })),
      hints: [
        'Double-click the dot, not the cell. A double-click on the cell opens it for editing; press [[Escape]] to leave it.',
        'Click `D2` once so that the dot shows. Move onto the dot until the pointer is a cross, then double-click.',
        `\`D2\` to \`D${LAST}\` each hold the formula for g, with the length and period of their own row. Dragging the dot to \`D${LAST}\` does the same.`,
      ],
      solve: (session) => {
        enter(session, { D2: G });
        fillDown(session, 'D2', LAST);
      },
      after: 'With 5 rows this saves a moment. A sensor can give you 500.',
    },
    {
      id: 'decimals',
      title: 'Show fewer decimals',
      body: [
        'Column D shows far more digits than a stopwatch can justify, and they make the results hard to compare.',
        `Select \`D2:D${LAST}\` by dragging over the cells. Then click Decrease decimal places in the toolbar until ${PLACES} decimals are left.`,
      ],
      target: { cells: `D2:D${LAST}`, action: 'fewerDecimals', path: [] },
      check: all(formulas({ cells: `D2:D${LAST}`, like: G }), decimals(`D2:D${LAST}`, PLACES)),
      hints: [
        'Select first, then use the button. It changes every selected cell at once.',
        'The button shows .0 with an arrow, and is marked in the toolbar. Each click takes one decimal away. If you go too far, the button beside it adds one back.',
        `\`D2\` should show \`9.75\`.`,
      ],
      solve: (session) => {
        pick(session, `D2:D${LAST}`);
        while (placesShown(session) > PLACES) stepDecimals(session, -1);
        while (placesShown(session) < PLACES) stepDecimals(session, 1);
      },
      after: 'Only the display changed. The cells still hold every digit, and formulas that use them calculate with all of them. That is why this is better than rounding the numbers themselves.',
    },
    {
      id: 'average',
      title: 'Average the results',
      body: [
        `Finish with one best value for g. In \`D${MEAN}\`, type \`=AVERAGE(\`, drag over the five results, type \`)\` and press [[Enter]].`,
        'A function has a name and brackets. Inside go the cells it works on. A colon means “to”, so `A2:A4` is `A2` to `A4`.',
      ],
      target: { cells: `D${MEAN}` },
      check: formulas({
        cells: `D${MEAN}`, like: `=AVERAGE(D2:D${LAST})`,
        mistakes: [
          { like: `=SUM(D2:D${LAST})`, say: 'That is the sum of the results. Use `AVERAGE`, which also divides by how many there are.' },
          { like: `=AVERAGE(C2:C${LAST})`, say: 'That averages the periods in column C. The results for g are in column D.' },
        ],
        wrong: `\`D${MEAN}\` should be the average of \`D2\` to \`D${LAST}\`.`,
      }),
      hints: [
        'The function does the adding and dividing. It only needs to know which cells.',
        `After \`=AVERAGE(\`, drag from \`D2\` to \`D${LAST}\`. The sheet writes the range for you.`,
        `Type \`=AVERAGE(D2:D${LAST})\` in \`D${MEAN}\`.`,
      ],
      solve: (session) => enter(session, { [`D${MEAN}`]: `=AVERAGE(D2:D${LAST})` }),
      after: 'The single results scatter to both sides. Averaging evens out some of that scatter, so the average is usually a better estimate than any one result.',
      link: { href: '/measurement/uncertainty', label: 'More about uncertainty' },
    },
  ],
  closing: [
    'You entered data, labelled it with units, and wrote formulas that point at cells. Dragging or double-clicking the fill handle copied them down the table.',
    'Correct any reading now, and the period, g and the average all follow.',
  ],
};
