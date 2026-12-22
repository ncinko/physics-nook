import { enter, lessonWorkbook } from './build.ts';
import { formulas, heading, numbers } from './checks.ts';
import { LENGTHS, SWINGS, TIMES } from './pendulum.ts';
import type { Lesson } from './types.ts';

const LAST = LENGTHS.length + 1;
const [, SECOND] = TIMES;
/** The first two digits the wrong way round, a common slip when copying. */
const SLIP = Number(String(SECOND).replace(/^(\d)(\d)/, '$2$1'));
const AGAIN = Number((TIMES[LENGTHS.length - 1] + 0.12).toFixed(2));

export const cells: Lesson = {
  id: 'cells',
  title: 'Cells and formulas',
  summary: 'Enter readings, write headings with units, and let formulas do the arithmetic.',
  minutes: 8,
  workbook: () => {
    const given = LENGTHS.slice(0, -1).flatMap((length, i) => [[`A${i + 2}`, length], [`B${i + 2}`, i === 1 ? SLIP : TIMES[i]]]);
    const workbook = lessonWorkbook('Cells and formulas', {
      A1: 'Length (m)', B1: `Time for ${SWINGS} swings (s)`, D1: 'g (m/s²)', ...Object.fromEntries(given),
      [`A${LAST + 2}`]: 'Last run, again', [`B${LAST + 2}`]: AGAIN, [`A${LAST + 3}`]: 'Average of both',
    }, { headings: [1], widths: { A: 115, B: 165 } });
    const [{ cells: map }] = workbook.sheets;
    // 9 would hide that the stopwatch reads to a hundredth.
    for (const [key, cell] of map) if (typeof cell.v === 'number' && !LENGTHS.includes(cell.v)) map.set(key, { ...cell, style: { numberFormat: '0.00' } });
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
      id: 'correct',
      title: 'Correct a reading',
      body: [
        `Look at \`B3\`. A longer pendulum swings more slowly, but ${SLIP} s is out of line with the rows around it. The notebook says ${SECOND} s: two digits were swapped.`,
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
      id: 'order',
      title: 'Brackets first',
      body: [
        `The last run was timed a second time, in \`B${LAST + 2}\`. In \`B${LAST + 3}\`, work out the average of \`B${LAST}\` and \`B${LAST + 2}\`.`,
        'A sheet follows the usual order: powers, then `*` and `/`, then `+` and `-`. Brackets go before all of them.',
      ],
      target: { cells: `B${LAST + 3}` },
      check: formulas({
        cells: `B${LAST + 3}`, like: `=(B${LAST}+B${LAST + 2})/2`,
        mistakes: [
          { like: `=B${LAST}+B${LAST + 2}/2`, say: `Without brackets, only \`B${LAST + 2}\` is divided by 2. Put brackets around the sum. An average always lies between the two readings, so ${(TIMES.at(-1)! + AGAIN / 2).toFixed(2)} s cannot be one.` },
          { like: `=B${LAST}+B${LAST + 2}`, say: 'That is the sum. Divide it by 2 for the average.' },
        ],
        wrong: `\`B${LAST + 3}\` should be the average of \`B${LAST}\` and \`B${LAST + 2}\`.`,
      }),
      hints: [
        'Which has to happen first, the adding or the dividing?',
        'Add the two cells inside brackets, then divide by 2.',
        `Type \`=(B${LAST}+B${LAST + 2})/2\`.`,
      ],
      solve: (session) => enter(session, { [`B${LAST + 3}`]: `=(B${LAST}+B${LAST + 2})/2` }),
      after: 'Check a new formula against a rough answer in your head. It catches most slips like a missing bracket.',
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
        cells: 'D2', like: '=4*PI()^2*A2/C2^2',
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
      solve: (session) => enter(session, { D2: '=4*PI()^2*A2/C2^2' }),
      after: 'That is close to the accepted 9.81 m/s². One length and a stopwatch cannot do much better. The scatter in the readings limits the result, not the arithmetic.',
      link: { href: '/measurement/uncertainty', label: 'More about uncertainty' },
    },
  ],
  closing: [
    'You can enter data, label it with units, and calculate with formulas that point at cells instead of repeating numbers.',
    'The rest of the table is still empty. You could write each formula by hand, but there is a quicker way: filling.',
  ],
};
