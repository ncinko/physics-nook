import { cellName } from '../address.ts';
import { addChart } from '../chartActions.ts';
import { selectRange } from '../selection.ts';
import type { Session } from '../session.ts';
import { createSheet, setInput } from '../workbook.ts';
import { enter, fillDown, lessonWorkbook, locate, pick } from './build.ts';
import { all, empty, formulas, heading, scatterOf } from './checks.ts';
import { CART, CART_FILE, CART_GAP, CART_HEADINGS, CART_NOTES, cartRows } from './data.ts';
import type { Check, Lesson } from './types.ts';

/** The imported sheet is named after the file. */
const NAME = CART_FILE.replace(/\.csv$/, '');
const at = (cells: string): string => `${NAME}!${cells}`;

const NOTES = CART_NOTES.length;
/** Where the reading without an echo is in the file, counted from 1. */
const GAP_ROW = NOTES + 2 + CART_GAP;
const READINGS = CART.filter(([, position]) => typeof position === 'number');
const LAST = READINGS.length + 1;
const rowOf = (time: number): number => READINGS.findIndex(([t]) => t === time) + 2;
/** The straight part of the graph. */
const [FROM, TO] = [0.5, 1.5];
const [R1, R2] = [rowOf(FROM), rowOf(TO)];
const ANSWER = LAST + 2;
const VELOCITY = '=(B4-B2)/(A4-A2)';
const SLOPE = `=SLOPE(C${R1}:C${R2},A${R1}:A${R2})`;

const imported: Check = ({ session }) => {
  if (locate(session.workbook, at('A1')).sheetId) return { done: true };
  const [first] = session.workbook.sheets;
  return { done: false, problem: session.engine.value(first.id, 0, 0) === null ? undefined : 'The file is not on its own sheet yet. Press [[undo]], import it again, and choose On a new sheet.' };
};

/** Only the headings and the 40 good readings are left. */
const cleaned: Check = ({ session }) => {
  const { sheetId } = locate(session.workbook, at('A1'));
  const no = (problem?: string) => ({ done: false, problem });
  if (!sheetId) return no('The imported sheet is gone. Press [[undo]] to bring it back.');
  const value = (row: number, col: number) => session.engine.value(sheetId, row, col);
  if (value(0, 0) !== CART_HEADINGS[0]) return no(READINGS.some(([time], i) => value(i, 0) === time && i < 2) ? 'The headings are gone too. Press [[undo]] and keep that row.' : 'There are still notes above the headings. Delete those rows.');
  for (const [i, reading] of READINGS.entries()) {
    const row = i + 1;
    const [time, position] = [value(row, 0), value(row, 1)];
    if (time === reading[0] && position === reading[1]) continue;
    const name = cellName(row, 1);
    if (typeof position === 'string') return no(`\`${name}\` still says “${position}”. Delete that row.`);
    if (time === CART[CART_GAP][0]) return no(`Row ${row + 1} has no measured position. Delete the whole row instead of changing \`${name}\`.`);
    return no(time === null ? `Row ${row + 1} is empty. Delete the whole row, not only its contents.` : `A reading is missing or changed at row ${row + 1}. Press [[undo]] until it is back.`);
  }
  return value(LAST, 0) === null && value(LAST, 1) === null ? { done: true } : no(`There is something extra in row ${LAST + 1}.`);
};

const deleteRows = (session: Session, from: number, to: number): void => {
  pick(session, at(`A${from}:B${to}`));
  session.deleteLines('row');
};

export const motion: Lesson = {
  id: 'motion',
  title: 'Motion sensor data',
  summary: 'Import a file, delete bad rows, calculate velocity, and find the acceleration from a graph.',
  minutes: 9,
  workbook: () => lessonWorkbook('Motion sensor data', {}),
  steps: [
    {
      id: 'import',
      title: 'Import the data',
      body: [
        'A motion sensor recorded the position of a cart on a ramp 20 times per second.',
        'Download the file below. Then choose File > Import, select the file, and click Import.',
      ],
      target: { action: 'importFile', path: ['File'] },
      link: { href: `data:text/csv;charset=utf-8,${encodeURIComponent(cartRows().map((row) => `${row.join(',')}\n`).join(''))}`, label: `Download ${CART_FILE}`, download: CART_FILE },
      check: imported,
      hints: [
        'Your browser saves the file in your Downloads folder.',
        'Open the File menu at the top of the sheet. Keep the option On a new sheet.',
        `Import \`${CART_FILE}\`. A new tab named \`${NAME}\` opens below the sheet.`,
      ],
      solve: (session) => {
        const sheet = createSheet(session.newSheetId(), NAME);
        cartRows().forEach((row, r) => row.forEach((text, c) => setInput(sheet, r, c, String(text))));
        session.run('import', { type: 'addSheet', sheet, index: session.workbook.sheets.length }, undefined, sheet.id);
      },
    },
    {
      id: 'clean',
      title: 'Delete the bad rows',
      body: [
        `Rows 1 and 2 are notes from the sensor, and row ${GAP_ROW} has no position.`,
        `Right-click the row number ${GAP_ROW} and choose Delete row. Then select rows 1 and 2 by dragging over their numbers, and delete them the same way.`,
      ],
      target: { cells: at(`A1:B${GAP_ROW}`) },
      check: cleaned,
      hints: [
        'Delete whole rows. Clearing a cell leaves an empty row.',
        'Click the row number at the left edge to select the row. Right-click it to open the menu.',
        `Row 1 should hold the headings, followed by ${READINGS.length} readings with no text or gaps.`,
      ],
      solve: (session) => {
        const { sheetId } = locate(session.workbook, at('A1'));
        const { engine } = session;
        for (let row = engine.usedSize(sheetId).rows - 1; row >= 0; row -= 1) {
          if (typeof engine.value(sheetId, row, 1) !== 'number' && engine.value(sheetId, row, 0) !== CART_HEADINGS[0]) deleteRows(session, row + 1, row + 1);
        }
      },
      after: 'Do not type 0 for a missing reading. It would count as a measured position of 0 m.',
    },
    {
      id: 'velocity',
      title: 'Calculate a velocity',
      body: [
        'Type `Velocity (m/s)` in `C1`.',
        'In `C3`, calculate the velocity from the readings just before and after it: the change in position from `B2` to `B4`, divided by the change in time from `A2` to `A4`.',
      ],
      target: { cells: at('C1:C3') },
      check: all(heading(at('C1'), /velocity|\bv\b/i, /^m\s*\/\s*s$/i, 'Velocity (m/s)'), formulas({
        cells: at('C3'), like: VELOCITY,
        mistakes: [
          { like: '=B4-B2/A4-A2', say: 'Put each difference in brackets: `(B4-B2)/(A4-A2)`.' },
          { like: '=(A4-A2)/(B4-B2)', say: 'The fraction is upside down. Divide the change in position by the change in time.' },
          { like: '=(B2-B4)/(A4-A2)', say: 'The sign is wrong. Subtract the earlier position from the later one: `B4-B2`.' },
          { like: '=B3/A3', say: 'This is position divided by time, not the change in position divided by the change in time.' },
          { like: '=(B4-B3)/(A4-A3)', say: 'This uses rows 3 and 4. Use the readings on both sides of row 3, in rows 2 and 4.' },
          { like: '=(B3-B2)/(A3-A2)', say: 'This uses rows 2 and 3. Use the readings on both sides of row 3, in rows 2 and 4.' },
        ],
        wrong: '`C3` should be the change in position from `B2` to `B4`, divided by the change in time from `A2` to `A4`.',
      })),
      hints: [
        'Velocity is Δx/Δt.',
        'Subtract the positions in brackets, subtract the times in brackets, and divide.',
        `Type \`${VELOCITY}\` in \`C3\`.`,
      ],
      solve: (session) => enter(session, { [at('C1')]: 'Velocity (m/s)', [at('C3')]: VELOCITY }),
      after: '`C2` stays empty because there is no reading before it.',
    },
    {
      id: 'fill',
      title: 'Fill the velocity column',
      body: [
        'Double-click the fill handle of `C3`.',
        `Then click \`C${LAST}\` and press [[Delete]]. There is no reading after row ${LAST}, so that velocity is wrong.`,
      ],
      target: { cells: at(`C3:C${LAST}`) },
      check: all(
        formulas({ cells: at(`C3:C${LAST - 1}`), like: VELOCITY }),
        empty([at(`C${LAST}`)], (name) => `\`${name}\` uses the empty row below the data, which counts as 0. Click it and press [[Delete]].`),
        empty([at('C2')], () => '`C2` should stay empty. There is no reading before it.'),
      ),
      hints: [
        `The last velocity you can calculate is in \`C${LAST - 1}\`.`,
        `After you fill the column, press [[jumpDown]] to reach \`C${LAST}\`.`,
        `Fill \`C3\` down to \`C${LAST - 1}\`, and leave \`C${LAST}\` empty.`,
      ],
      solve: (session) => {
        enter(session, { [at('C3')]: VELOCITY });
        fillDown(session, at('C3'), LAST - 1);
        pick(session, at(`C${LAST}`));
        session.clearSelection();
      },
    },
    {
      id: 'graph',
      title: 'Graph velocity vs. time',
      body: ['Click the column letter A. Hold [[Mod]] and click the column letter C. Then choose Insert > Chart.'],
      target: { action: 'chart', path: ['Insert'] },
      check: scatterOf({ x: at(`A3:A${LAST - 1}`), y: at(`C3:C${LAST - 1}`) }),
      hints: [
        'Select only the time and velocity columns.',
        'The column letters are above the first row. Both columns should be highlighted before you insert the chart.',
        'Insert a scatter chart with time (column A) on the x axis and velocity (column C) on the y axis.',
      ],
      solve: (session) => {
        const { range } = locate(session.workbook, at(`A1:A${LAST}`));
        pick(session, at('A1'));
        session.select({ ...selectRange(range), ranges: [range, { ...range, c1: 2, c2: 2 }] });
        addChart(session);
        session.selectChart(null);
      },
      after: 'The cart is released at 0.4 s and stopped at about 1.65 s. In between, the graph is a straight line, so the acceleration is constant.',
    },
    {
      id: 'slope',
      title: 'Find the acceleration',
      body: [
        'The acceleration is the slope of the straight part of the graph.',
        `Rows ${R1} to ${R2} cover ${FROM} s to ${TO} s. In \`C${ANSWER}\`, below the table, calculate the slope for those rows with \`SLOPE(y values, x values)\`.`,
      ],
      target: { cells: at(`C${ANSWER}`) },
      check: formulas({
        cells: at(`C${ANSWER}`), like: SLOPE,
        mistakes: [
          { like: `=SLOPE(A${R1}:A${R2},C${R1}:C${R2})`, say: '`SLOPE` takes the y values first. Put the velocities before the times.' },
          { like: `=SLOPE(B${R1}:B${R2},A${R1}:A${R2})`, say: 'This is the slope of position. Use the velocities, in column C.' },
          { like: `=SLOPE(C3:C${LAST - 1},A3:A${LAST - 1})`, say: `This includes the time before the release and after the stop. Use only rows ${R1} to ${R2}.` },
        ],
        wrong: `\`C${ANSWER}\` should be the slope of \`C${R1}:C${R2}\` against \`A${R1}:A${R2}\`.`,
      }),
      hints: [
        'Velocity is on the y axis and time on the x axis.',
        'Separate the two ranges with a comma. Both must have the same number of rows.',
        `Type \`${SLOPE}\` in \`C${ANSWER}\`.`,
      ],
      solve: (session) => enter(session, { [at(`C${ANSWER}`)]: SLOPE }),
      after: 'The acceleration is about 0.8 m/s².',
    },
  ],
  closing: ['You can now import sensor data, clean it, and calculate velocity and acceleration from position.', 'The next lesson does the reverse: it calculates position from acceleration.'],
};
