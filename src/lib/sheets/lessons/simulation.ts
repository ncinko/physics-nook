import { addChart } from '../chartActions.ts';
import { enter, lessonWorkbook, pick } from './build.ts';
import { all, formulas, numbers, scatterOf, stopsBefore } from './checks.ts';
import type { Lesson } from './types.ts';

const STEP = 0.1;
const END = 4;
const HEADINGS = 6;
const START = HEADINGS + 1;
const FIRST = START + 1;
const LAST = START + Math.round(END / STEP);
const TIME = `=A${START}+$B$1`;
const VELOCITY = `=C${START}+$B$4*$B$1`;
const POSITION = `=B${START}+C${START}*$B$1`;

export const simulation: Lesson = {
  id: 'simulation',
  title: 'Simulate motion',
  summary: 'Calculate velocity and position one time step at a time, and graph position vs. time.',
  minutes: 7,
  workbook: () => lessonWorkbook('Simulate motion', {
    A1: 'Time step (s)', B1: STEP, A2: 'Starting position (m)', B2: 0, A3: 'Starting velocity (m/s)', B3: 2, A4: 'Acceleration (m/s²)', B4: -1,
    [`A${HEADINGS}`]: 'Time (s)', [`B${HEADINGS}`]: 'Position (m)', [`C${HEADINGS}`]: 'Velocity (m/s)',
  }, { headings: [HEADINGS], formats: { [`A${START}:A${LAST}`]: '0.0', [`B${START}:C${LAST}`]: '0.00' }, widths: { A: 170, C: 110 } }),
  steps: [
    {
      id: 'start',
      title: 'Set the starting values',
      body: [
        'A cart is launched up a ramp at 2 m/s. Its acceleration is −1 m/s², so it slows down and rolls back. You will calculate its motion in steps of 0.1 s.',
        `Row ${START} is the start. Type \`0\` in \`A${START}\`, \`=B2\` in \`B${START}\` and \`=B3\` in \`C${START}\`.`,
      ],
      target: { cells: `A${START}:C${START}` },
      check: all(
        numbers({ [`A${START}`]: 0 }),
        formulas({ cells: `B${START}`, like: '=B2', mistakes: [{ like: '=B3', say: '`B3` is the starting velocity. The starting position is in `B2`.' }] }),
        formulas({ cells: `C${START}`, like: '=B3', mistakes: [{ like: '=B2', say: '`B2` is the starting position. The starting velocity is in `B3`.' }] }),
      ),
      hints: [
        'Use formulas for the position and velocity, so that they follow the values at the top.',
        `Press [[Tab]] after each entry to move to the next column.`,
        `Type \`0\`, \`=B2\` and \`=B3\` in row ${START}.`,
      ],
      solve: (session) => enter(session, { [`A${START}`]: 0, [`B${START}`]: '=B2', [`C${START}`]: '=B3' }),
    },
    {
      id: 'time',
      title: 'Calculate the next time',
      body: [
        'New time = old time + time step',
        `In \`A${FIRST}\`, type \`=A${START}+\`, click \`B1\`, press [[F4]] to lock it as \`$B$1\`, and press [[Enter]].`,
      ],
      target: { cells: `A${START}:A${FIRST}` },
      check: formulas({ cells: `A${FIRST}`, like: TIME, wrong: `\`A${FIRST}\` should be the time in \`A${START}\` plus the time step in \`B1\`.` }),
      hints: [
        'The old time is in the row above.',
        `Add \`A${START}\` and \`$B$1\`.`,
        `Type \`${TIME}\` in \`A${FIRST}\`.`,
      ],
      solve: (session) => enter(session, { [`A${FIRST}`]: TIME }),
    },
    {
      id: 'velocity',
      title: 'Calculate the next velocity',
      body: [
        'New velocity = old velocity + acceleration × time step',
        `Write this formula in \`C${FIRST}\`. Lock the references to \`B4\` and \`B1\` with \`$\`.`,
      ],
      target: { cells: `C${FIRST}` },
      check: formulas({
        cells: `C${FIRST}`, like: VELOCITY,
        mistakes: [
          { like: `=C${START}+$B$4`, say: 'Multiply the acceleration by the time step, `$B$1`.' },
          { like: `=C${START}-$B$4*$B$1`, say: 'Add the change in velocity. The acceleration in `B4` is already negative.' },
          { like: '=$B$4*$B$1', say: `This is only the change in velocity. Add the old velocity, in \`C${START}\`.` },
        ],
        wrong: `\`C${FIRST}\` should be the old velocity in \`C${START}\` plus acceleration × time step.`,
      }),
      hints: [
        'The old velocity is in the row above.',
        'The acceleration is in `B4` and the time step in `B1`.',
        `Type \`${VELOCITY}\` in \`C${FIRST}\`.`,
      ],
      solve: (session) => enter(session, { [`C${FIRST}`]: VELOCITY }),
    },
    {
      id: 'position',
      title: 'Calculate the next position',
      body: [
        'New position = old position + old velocity × time step',
        `Write this formula in \`B${FIRST}\`.`,
      ],
      target: { cells: `B${FIRST}` },
      check: formulas({
        cells: `B${FIRST}`, like: POSITION,
        mistakes: [
          { like: `=B${START}+C${FIRST}*$B$1`, say: `This uses the new velocity. Use the old velocity, in \`C${START}\`.` },
          { like: `=B${START}+(C${START}+C${FIRST})/2*$B$1`, say: `This uses the average velocity, which is more accurate. For this lesson, use the old velocity, in \`C${START}\`.` },
          { like: `=B${START}+C${START}`, say: 'Multiply the velocity by the time step, `$B$1`.' },
          { like: `=C${START}*$B$1`, say: `This is only the change in position. Add the old position, in \`B${START}\`.` },
        ],
        wrong: `\`B${FIRST}\` should be the old position in \`B${START}\` plus old velocity × time step.`,
      }),
      hints: [
        `The old position and velocity are both in row ${START}.`,
        `Multiply \`C${START}\` by \`$B$1\`, then add \`B${START}\`.`,
        `Type \`${POSITION}\` in \`B${FIRST}\`.`,
      ],
      solve: (session) => enter(session, { [`B${FIRST}`]: POSITION }),
    },
    {
      id: 'fill',
      title: 'Run the simulation',
      body: [`Click the name box at the top left, type \`A${FIRST}:C${LAST}\` and press [[Enter]]. Then press [[fillDown]] to calculate every step up to ${END} s.`],
      target: { cells: `A${FIRST}:C${LAST}` },
      check: all(
        stopsBefore(`A${LAST + 1}`),
        formulas({ cells: `A${FIRST}:A${LAST}`, like: TIME }), formulas({ cells: `C${FIRST}:C${LAST}`, like: VELOCITY }), formulas({ cells: `B${FIRST}:B${LAST}`, like: POSITION }),
      ),
      hints: [
        `The formulas in row ${FIRST} work for every later row.`,
        `The selection must start in row ${FIRST}. You can also select \`A${FIRST}:C${FIRST}\` and drag the fill handle down to row ${LAST}.`,
        `Fill \`A${FIRST}:C${FIRST}\` down to row ${LAST}, where the time is ${END} s.`,
      ],
      solve: (session) => {
        enter(session, { [`A${FIRST}`]: TIME, [`B${FIRST}`]: POSITION, [`C${FIRST}`]: VELOCITY });
        pick(session, `A${FIRST}:C${LAST}`);
        session.fillToward('down');
      },
    },
    {
      id: 'graph',
      title: 'Graph position vs. time',
      body: [`Select \`A${HEADINGS}:B${LAST}\`, the times and positions with their headings. Then choose Insert > Chart.`],
      target: { cells: `A${HEADINGS}:B${LAST}`, action: 'chart', path: ['Insert'] },
      check: scatterOf({ x: `A${START}:A${LAST}`, y: `B${START}:B${LAST}` }),
      hints: [
        'Do not include the velocity column.',
        `Type \`A${HEADINGS}:B${LAST}\` in the name box and press [[Enter]] to select the cells.`,
        'Insert a scatter chart with time on the x axis and position on the y axis.',
      ],
      solve: (session) => {
        pick(session, `A${HEADINGS}:B${LAST}`);
        addChart(session);
        session.selectChart(null);
      },
      after: 'The cart rises to about 2 m, stops, and rolls back. Close the chart editor, then change the starting velocity in `B3` or the acceleration in `B4` and watch the graph.',
    },
  ],
  closing: [
    `The equation x = x₀ + v₀t + ½at² gives 0 m at ${END} s, but the simulation gives 0.2 m. The velocity changes during each step, and the simulation uses only its value at the start.`,
    'For a smaller error, use a time step of 0.05 s and twice as many rows.',
  ],
};
