import { cellKey, cellName } from '../address.ts';
import { addChart } from '../chartActions.ts';
import { Engine } from '../engine.ts';
import { formatNumber } from '../numberFormat.ts';
import { selectRange } from '../selection.ts';
import type { Session } from '../session.ts';
import { tableWorkbook } from '../handoff.ts';
import { timeDecimals } from '../../sensors/sheetTable.ts';
import { createSheet, setInput } from '../workbook.ts';
import type { Workbook } from '../workbook.ts';
import { enter, fillDown, lessonWorkbook, locate, pick } from './build.ts';
import { all, either, empty, formulas, heading, scatterOf } from './checks.ts';
import { CART, CART_FILE, CART_GAP, CART_HEADINGS, CART_NOTES, cartRows } from './data.ts';
import type { Check, Lesson, LessonData, Step } from './types.ts';

/** The imported sheet is named after the file. */
const NAME = CART_FILE.replace(/\.csv$/, '');
const NOTES = CART_NOTES.length;
/** Where the reading without an echo is in the file, counted from 1. */
const GAP_ROW = NOTES + 2 + CART_GAP;
const VELOCITY = '=(B4-B2)/(A4-A2)';

type Reading = readonly [time: number, position: number];

/** What the steps need to know about the data, once the bad rows are gone. */
interface Table {
  /** The sheet, as it is written before a cell: "cart_run!", or nothing for the first one. */
  sheet: string;
  readings: readonly Reading[];
  /** Times of the readings without a position. */
  gaps: ReadonlySet<number>;
  /** Rows on the straight part of the graph, counted from 1. */
  straight: readonly [from: number, to: number];
  /** Where the acceleration goes. */
  answer: string;
}

const lastRow = ({ readings }: Table): number => readings.length + 1;
const slopeOf = ({ straight: [from, to] }: Table): string => `=SLOPE(C${from}:C${to},A${from}:A${to})`;

/** Only the headings and the good readings are left. */
const cleaned = ({ sheet, readings, gaps }: Table): Check => ({ session }) => {
  const { sheetId } = locate(session.workbook, `${sheet}A1`);
  const no = (problem?: string) => ({ done: false, problem });
  if (!sheetId) return no('The imported sheet is gone. Press [[undo]] to bring it back.');
  const value = (row: number, col: number) => session.engine.value(sheetId, row, col);
  if (value(0, 0) !== CART_HEADINGS[0]) return no(readings.some(([time], i) => value(i, 0) === time && i < 2) ? 'The headings are gone too. Press [[undo]] and keep that row.' : 'There are still notes above the headings. Delete those rows.');
  for (const [i, reading] of readings.entries()) {
    const row = i + 1;
    const [time, position] = [value(row, 0), value(row, 1)];
    if (time === reading[0] && position === reading[1]) continue;
    const name = cellName(row, 1);
    if (typeof position === 'string') return no(`\`${name}\` still says “${position}”. Delete that row.`);
    if (typeof time === 'number' && gaps.has(time)) return no(position === null ? `Row ${row + 1} has no position. Delete the whole row.` : `Row ${row + 1} has no measured position. Delete the whole row instead of changing \`${name}\`.`);
    return no(time === null ? `Row ${row + 1} is empty. Delete the whole row, not only its contents.` : `A reading is missing or changed at row ${row + 1}. Press [[undo]] until it is back.`);
  }
  const last = readings.length + 1;
  return value(last, 0) === null && value(last, 1) === null ? { done: true } : no(`There is something extra in row ${last + 1}.`);
};

/** Deletes every row above the last reading that is neither the headings nor a good reading. */
const clean = ({ sheet, readings, gaps }: Table) => (session: Session): void => {
  const { sheetId } = locate(session.workbook, `${sheet}A1`);
  const value = (row: number, col: number) => session.engine.value(sheetId, row, col);
  let row = session.engine.usedSize(sheetId).rows - 1;
  while (row > 0 && value(row, 0) !== readings.at(-1)![0]) row -= 1;
  for (; row >= 0; row -= 1) {
    const time = value(row, 0);
    if (time === CART_HEADINGS[0] || (typeof value(row, 1) === 'number' && !gaps.has(time as number))) continue;
    pick(session, `${sheet}A${row + 1}:B${row + 1}`);
    session.deleteLines('row');
  }
};

/** The sheet with every formula in it. */
const finished = (table: Table): Workbook => {
  const last = lastRow(table);
  return lessonWorkbook('', Object.fromEntries([
    ...table.readings.flatMap(([time, position], i) => [[`A${i + 2}`, time], [`B${i + 2}`, position]]),
    ...Array.from({ length: last - 3 }, (_, i) => [`C${i + 3}`, `=(B${i + 4}-B${i + 2})/(A${i + 4}-A${i + 2})`]),
    [table.answer, slopeOf(table)],
  ]));
};

/** From position to acceleration: the same steps for the sample file and for a student's own run. */
const analysis = (table: Table, text: { graphAfter: string; slope: string[]; slopeAfter: string; slopeMistakes?: { like: string; say: string }[] }): Step[] => {
  const at = (cells: string): string => table.sheet + cells;
  const last = lastRow(table);
  const [from, to] = table.straight;
  const { answer } = table;
  const slope = slopeOf(table);
  return [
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
        `Then click \`C${last}\` and press [[Delete]]. There is no reading after row ${last}, so that velocity is wrong.`,
      ],
      target: { cells: at(`C3:C${last}`) },
      check: all(
        formulas({ cells: at(`C3:C${last - 1}`), like: VELOCITY }),
        empty([at(`C${last}`)], (name) => `\`${name}\` uses the empty row below the data, which counts as 0. Click it and press [[Delete]].`),
        empty([at('C2')], () => '`C2` should stay empty. There is no reading before it.'),
      ),
      hints: [
        `The last velocity you can calculate is in \`C${last - 1}\`.`,
        `After you fill the column, press [[jumpDown]] to reach \`C${last}\`.`,
        `Fill \`C3\` down to \`C${last - 1}\`, and leave \`C${last}\` empty.`,
      ],
      solve: (session) => {
        enter(session, { [at('C3')]: VELOCITY });
        fillDown(session, at('C3'), last - 1);
        pick(session, at(`C${last}`));
        session.clearSelection();
      },
    },
    {
      id: 'graph',
      title: 'Graph velocity vs. time',
      body: ['Click the column letter A. Hold [[Mod]] and click the column letter C. Then choose Insert > Chart.'],
      target: { action: 'chart', path: ['Insert'] },
      check: scatterOf({ x: at(`A3:A${last - 1}`), y: at(`C3:C${last - 1}`) }),
      hints: [
        'Select only the time and velocity columns.',
        'The column letters are above the first row. Both columns should be highlighted before you insert the chart.',
        'Insert a scatter chart with time (column A) on the x axis and velocity (column C) on the y axis.',
      ],
      solve: (session) => {
        const { range } = locate(session.workbook, at(`A1:A${last}`));
        pick(session, at('A1'));
        session.select({ ...selectRange(range), ranges: [range, { ...range, c1: 2, c2: 2 }] });
        addChart(session);
        session.selectChart(null);
      },
      after: text.graphAfter,
    },
    {
      id: 'slope',
      title: 'Find the acceleration',
      body: text.slope,
      target: { cells: at(answer) },
      check: formulas({
        cells: at(answer), like: slope,
        mistakes: [
          { like: `=SLOPE(A${from}:A${to},C${from}:C${to})`, say: '`SLOPE` takes the y values first. Put the velocities before the times.' },
          { like: `=SLOPE(B${from}:B${to},A${from}:A${to})`, say: 'This is the slope of position. Use the velocities, in column C.' },
          ...(text.slopeMistakes ?? []),
        ],
        wrong: `\`${answer}\` should be the slope of \`C${from}:C${to}\` against \`A${from}:A${to}\`.`,
      }),
      hints: [
        'Velocity is on the y axis and time on the x axis.',
        'Separate the two ranges with a comma. Both must have the same number of rows.',
        `Type \`${slope}\` in \`${answer}\`.`,
      ],
      solve: (session) => enter(session, { [at(answer)]: slope }),
      after: text.slopeAfter,
    },
  ];
};

const READINGS = CART.filter((reading): reading is Reading => typeof reading[1] === 'number');
const rowOf = (time: number): number => READINGS.findIndex(([t]) => t === time) + 2;
/** The straight part of the graph. */
const [FROM, TO] = [0.5, 1.5];
const SAMPLE: Table = {
  sheet: `${NAME}!`,
  readings: READINGS,
  gaps: new Set([CART[CART_GAP][0]]),
  straight: [rowOf(FROM), rowOf(TO)],
  answer: `C${READINGS.length + 3}`,
};

const NO_ZERO = 'Do not type 0 for a missing reading. It would count as a measured position of 0 m.';
const NEXT = 'The next lesson does the reverse: it calculates position from acceleration.';

const imported: Check = ({ session }) => {
  if (locate(session.workbook, `${NAME}!A1`).sheetId) return { done: true };
  const [first] = session.workbook.sheets;
  return { done: false, problem: session.engine.value(first.id, 0, 0) === null ? undefined : 'The file is not on its own sheet yet. Press [[undo]], import it again, and choose On a new sheet.' };
};

// --- The student's own run -------------------------------------------------------------------

/** Fewer good readings than this do not make a graph. */
const FEWEST = 5;

/** Why there is no lesson for a run, or null when there is. */
export const runProblem = ({ position }: LessonData): string | null =>
  position.filter(Number.isFinite).length < FEWEST ? `Select an interval with at least ${FEWEST} readings.` : null;

const listed = (rows: readonly number[]): string => (rows.length === 1 ? `${rows[0]}` : `${rows.slice(0, -1).join(', ')} and ${rows.at(-1)}`);

const withData = ({ t, position, labAcceleration }: LessonData): Lesson => {
  // Missing readings at the ends leave nothing to clean up.
  const isGood = position.map((value) => Number.isFinite(value));
  const [first, end] = [isGood.indexOf(true), isGood.lastIndexOf(true) + 1];
  const all = t.slice(first, end).map((time, i) => [time, position[first + i]] as const);
  const readings = all.filter(([, value]) => Number.isFinite(value));
  const gaps = all.flatMap(([, value], i) => (Number.isFinite(value) ? [] : [i + 2]));
  const last = readings.length + 1;
  const [answer, lab, difference] = [2, 3, 4].map((below) => `B${last + below}`);
  const table: Table = { sheet: '', readings, gaps: new Set(gaps.map((row) => all[row - 2][0])), straight: [3, last - 1], answer };
  const canCompare = labAcceleration !== undefined && Number.isFinite(labAcceleration) && labAcceleration !== 0;

  const workbook = (): Workbook => {
    const made = tableWorkbook({
      title: motion.title,
      columns: [
        { heading: CART_HEADINGS[0], values: all.map(([time]) => time), decimals: timeDecimals(t) },
        { heading: CART_HEADINGS[1], values: all.map(([, value]) => value), decimals: 3 },
      ],
    });
    const [sheet] = made.sheets;
    const under = all.length + 2;
    sheet.rows = Math.max(sheet.rows, under + 3);
    setInput(sheet, under, 0, 'Acceleration (m/s²)');
    if (canCompare) {
      setInput(sheet, under + 1, 0, 'Sensor Lab (m/s²)');
      sheet.cells.set(cellKey(under + 1, 1), { v: labAcceleration, style: { numberFormat: '0.000' } });
      setInput(sheet, under + 2, 0, 'Difference (%)');
    }
    sheet.colInfo.set(0, { size: 150 });
    return made;
  };

  const slope = finished(table);
  const found = new Engine(slope).value(slope.sheets[0].id, last + 1, 1);
  const steps = analysis(table, {
    graphAfter: 'If the points follow a straight line, the acceleration is constant.',
    slope: [
      'The acceleration is the slope of this graph.',
      `In \`${answer}\`, below the table, calculate the slope for rows 3 to ${last - 1} with \`SLOPE(y values, x values)\`.`,
    ],
    slopeAfter: typeof found === 'number' ? `The acceleration is about ${formatNumber(found, '0.00').replace('-', '−')} m/s².` : '',
  });
  if (gaps.length) {
    const isOne = gaps.length === 1;
    const rows = `${isOne ? 'Row' : 'Rows'} ${listed(gaps)}`;
    steps.unshift({
      id: 'clean',
      title: isOne ? 'Delete the bad row' : 'Delete the bad rows',
      body: [
        `${rows} ${isOne ? 'has' : 'have'} no position, because the detector received no echo.`,
        isOne
          ? `Right-click the row number ${gaps[0]} and choose Delete row.`
          : 'Right-click each row number and choose Delete row. Start at the bottom, so that the other row numbers stay the same.',
      ],
      target: { cells: `A${gaps[0]}:B${gaps.at(-1)}` },
      check: cleaned(table),
      hints: [
        'Delete whole rows. Clearing a cell leaves an empty row.',
        'Click the row number at the left edge to select the row. Right-click it to open the menu.',
        `Row 1 should hold the headings, followed by ${readings.length} readings with no gaps.`,
      ],
      solve: clean(table),
      after: NO_ZERO,
    });
  }
  if (canCompare) {
    const like = `=ABS((${answer}-${lab})/${lab})*100`;
    const where = { cells: difference };
    steps.push({
      id: 'compare',
      title: 'Compare with Sensor Lab',
      body: [
        `\`${lab}\` holds the acceleration that Sensor Lab found.`,
        `In \`${difference}\`, calculate the percent difference: subtract \`${lab}\` from \`${answer}\`, divide by \`${lab}\`, and multiply by 100.`,
      ],
      target: where,
      // With or without its sign.
      check: either(
        formulas({
          ...where, like,
          mistakes: [
            { like: `=ABS(${answer}-${lab})/${lab}`, say: 'Multiply by 100 to get a percentage.' },
            { like: `=ABS(${answer}-${lab})*100`, say: `Divide the difference by \`${lab}\`.` },
            { like: `=${answer}/${lab}*100`, say: `Subtract \`${lab}\` from \`${answer}\` before you divide.` },
            { like: `=${answer}-${lab}/${lab}*100`, say: `Put the difference in brackets: \`(${answer}-${lab})\`.` },
          ],
          wrong: `\`${difference}\` should be the difference between \`${answer}\` and \`${lab}\`, divided by \`${lab}\`, times 100.`,
        }),
        formulas({ ...where, like: `=(${answer}-${lab})/${lab}*100` }),
        formulas({ ...where, like: `=(${lab}-${answer})/${lab}*100` }),
      ),
      hints: [
        'Put the subtraction in brackets.',
        '`ABS` makes a negative difference positive.',
        `Type \`${like}\` in \`${difference}\`.`,
      ],
      solve: (session) => enter(session, { [difference]: like }),
      after: 'Sensor Lab finds each velocity from all the readings within 0.25 s on either side. You used two readings for each, so a small difference is expected.',
    });
  }
  const [opening] = steps;
  steps[0] = { ...opening, body: ['These are the positions of your cart from Sensor Lab.', ...opening.body] };
  return {
    ...motion,
    summary: 'Calculate velocity from your own run, and find the acceleration from a graph.',
    workbook,
    steps,
    closing: ['You can now calculate velocity and acceleration from position.', NEXT],
    link: undefined,
  };
};

// --- The sample file --------------------------------------------------------------------------

export const motion: Lesson = {
  id: 'motion',
  title: 'Motion sensor data',
  summary: 'Import a file, delete bad rows, calculate velocity, and find the acceleration from a graph.',
  minutes: 9,
  withData,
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
      target: { cells: `${NAME}!A1:B${GAP_ROW}` },
      check: cleaned(SAMPLE),
      hints: [
        'Delete whole rows. Clearing a cell leaves an empty row.',
        'Click the row number at the left edge to select the row. Right-click it to open the menu.',
        `Row 1 should hold the headings, followed by ${READINGS.length} readings with no text or gaps.`,
      ],
      solve: clean(SAMPLE),
      after: NO_ZERO,
    },
    ...analysis(SAMPLE, {
      graphAfter: 'The cart is released at 0.4 s and stopped at about 1.65 s. In between, the graph is a straight line, so the acceleration is constant.',
      slope: [
        'The acceleration is the slope of the straight part of the graph.',
        `Rows ${SAMPLE.straight[0]} to ${SAMPLE.straight[1]} cover ${FROM} s to ${TO} s. In \`${SAMPLE.answer}\`, below the table, calculate the slope for those rows with \`SLOPE(y values, x values)\`.`,
      ],
      slopeAfter: 'The acceleration is about 0.8 m/s².',
      slopeMistakes: [
        { like: `=SLOPE(C3:C${READINGS.length},A3:A${READINGS.length})`, say: `This includes the time before the release and after the stop. Use only rows ${SAMPLE.straight[0]} to ${SAMPLE.straight[1]}.` },
      ],
    }),
  ],
  closing: ['You can now import sensor data, clean it, and calculate velocity and acceleration from position.', NEXT],
  link: { href: '/measurement/sensor-lab?guide=motion#sensor-lab', label: 'Record your own cart in Sensor Lab' },
};
