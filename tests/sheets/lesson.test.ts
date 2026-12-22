/** Lessons: the checks, following a lesson, and every lesson the right way, another way and the wrong way. */
import assert from 'node:assert/strict';
import { combine, formatMeasurement } from '../../src/lib/measurement/uncertainty.ts';
import { enter, fillDown, fillRight, pick, showDecimals } from '../../src/lib/sheets/lessons/build.ts';
import { stepDecimals } from '../../src/lib/sheets/formatting.ts';
import type { Entries } from '../../src/lib/sheets/lessons/build.ts';
import { all, decimals, did, formulas, heading, numbers, selected } from '../../src/lib/sheets/lessons/checks.ts';
import { createRng } from '../../src/lib/shared/rng.ts';
import { computeFit } from '../../src/lib/sensors/analysis.ts';
import { velocity } from '../../src/lib/sensors/derived.ts';
import { either } from '../../src/lib/sheets/lessons/checks.ts';
import { runProblem } from '../../src/lib/sheets/lessons/motion.ts';
import { lessonFor, readRun, writeRun } from '../../src/lib/sheets/lessons/runData.ts';
import { LESSONS, findLesson } from '../../src/lib/sheets/lessons/index.ts';
import { TIMES } from '../../src/lib/sheets/lessons/data.ts';
import { addChart } from '../../src/lib/sheets/chartActions.ts';
import { selectRange } from '../../src/lib/sheets/selection.ts';
import { LessonRun } from '../../src/lib/sheets/lessons/run.ts';
import type { Check, CheckResult, Lesson, LessonData } from '../../src/lib/sheets/lessons/types.ts';
import { SHORTCUTS } from '../../src/lib/sheets/shortcuts.ts';
import { Session } from '../../src/lib/sheets/session.ts';
import { parseWorkbook, serializeWorkbook } from '../../src/lib/sheets/workbook.ts';
import { workbookOf } from './helpers.ts';
import type { Cells } from './helpers.ts';

const look = (check: Check, cells: Cells): CheckResult => check({ session: new Session(workbookOf(cells)), events: [] });
const passes = (check: Check, cells: Cells, what: string): void => assert.deepEqual(look(check, cells), { done: true }, what);
const fails = (check: Check, cells: Cells, why: RegExp): void => {
  const { done, problem } = look(check, cells);
  assert.equal(done, false, JSON.stringify(cells));
  assert.match(problem ?? '(no message)', why);
};

const RUNS: Cells = { A1: 'd (m)', B1: 't (s)', A2: 1.2, B2: 0.5, A3: 2.1, B3: 0.7, A4: 3.9, B4: 1.1, F1: 9.81 };

const checking = (): void => {
  const speed = formulas({ cells: 'C2:C4', like: '=A2/B2', mistakes: [{ like: '=B2/A2', say: 'Upside down.' }] });
  passes(speed, { ...RUNS, C2: '=A2/B2', C3: '=A3/B3', C4: '=A4/B4' }, 'plain');
  passes(speed, { ...RUNS, C2: '=ARRAYFORMULA(A2:A4/B2:B4)' }, 'one array formula for all');
  passes(speed, { ...RUNS, C2: '=A2*(1/B2)', C3: '=A3*B3^-1', C4: '=1/(B4/A4)' }, 'three other ways');
  passes(speed, { ...RUNS, H2: '=B2', C2: '=A2/H2', C3: '=A3/B3', C4: '=A4/B4' }, 'through another cell');
  assert.deepEqual(look(speed, { ...RUNS, C2: '=A2/B2' }), { done: false, problem: undefined, progress: '1 of 3 cells' });
  fails(speed, { ...RUNS, C2: 'A2/B2' }, /does not start with `=`/);
  fails(speed, { ...RUNS, C2: 2.4 }, /typed number/);
  fails(speed, { ...RUNS, C2: '2.4 m/s' }, /cell with a unit/);
  fails(speed, { ...RUNS, C2: '=B2/A2' }, /Upside down/);
  fails(speed, { ...RUNS, C2: '=ROUND(A2/B2,1)', C3: '=ROUND(A3/B3,1)', C4: '=ROUND(A4/B4,1)' }, /rounds too early/);
  fails(speed, { ...RUNS, C2: '=A2/0.5', C3: '=A3/B3', C4: '=A4/B4' }, /`C2` does not depend on `B2`/);
  fails(speed, { ...RUNS, C2: '=1.2/B2', C3: '=A3/B3', C4: '=A4/B4' }, /depend on `A2`/);
  fails(speed, { ...RUNS, C2: '=A2/Z2' }, /#DIV\/0!/);
  fails(speed, { ...RUNS, C2: '=A2+B2' }, /not right/);
  // Text in an input is the input's problem, and must not stop the check from answering.
  assert.equal(look(speed, { ...RUNS, A3: 'x', C2: '=A2/B2' }).done, false);

  const fall = formulas({ cells: 'C2:C4', like: '=A2/$F$1' });
  passes(fall, { ...RUNS, C2: '=A2/F$1', C3: '=A3/F$1', C4: '=A4/F$1' }, 'only the row needs a $');
  fails(fall, { ...RUNS, C2: '=A2/F1', C3: '=A3/F2', C4: '=A4/F3' }, /`C3` uses `F2` instead of `F1`.*until it reads `\$F\$1`/);
  fails(fall, { ...RUNS, C2: '=A2/9.81', C3: '=A3/9.81', C4: '=A4/9.81' }, /depend on `F1`/);

  const mean = formulas({ cells: 'B6', like: '=AVERAGE(B2:B4)' });
  passes(mean, { ...RUNS, B6: '=SUM(B2:B4)/COUNT(B2:B4)' }, 'another way to an average');
  passes(mean, { ...RUNS, B6: '=(B2+B3+B4)/3' }, 'cell by cell');
  passes(mean, { ...RUNS, B6: '=AVERAGE(B1:B4)' }, 'a heading in the range does no harm');
  fails(mean, { ...RUNS, B6: '=AVERAGE(B2:B3)' }, /uses `B2:B3`, but the readings are in `B2:B4`/);
  // The same average by chance.
  fails(mean, { ...RUNS, B3: 0.8, B6: '=AVERAGE(B2,B4)' }, /depend on `B2:B4`/);

  const area = formulas({ cells: 'C2', like: '=PI()*A2^2' });
  fails(area, { ...RUNS, C2: '=3.14*A2^2' }, /not accurate enough for π/);

  const typed = numbers({ A6: 1.5, B6: 20 });
  passes(typed, { A6: '1.50', B6: 20 }, 'numbers');
  fails(typed, { A6: '1.5 m', B6: 20 }, /cell with a unit/);
  fails(typed, { A6: 15, B6: 20 }, /should be `1.5`/);
  assert.deepEqual(look(typed, { A6: 1.5 }), { done: false, problem: undefined, progress: '1 of 2 cells' });

  const period = heading('C1', /period/i, /^s$/, 'Period (s)');
  passes(period, { C1: 'period T [s]' }, 'heading');
  fails(period, { C1: 'Period' }, /Add the unit/);
  fails(period, { C1: 'Period (m)' }, /Check the unit/);
  fails(period, { C1: '(s)' }, /Name the quantity/);
};

const tiny: Lesson = {
  id: 'tiny', title: 'Tiny', summary: '', minutes: 1, closing: [], workbook: () => workbookOf({ A1: 2 }),
  steps: [
    { id: 'read', title: '', body: [] },
    { id: 'double', title: '', body: [], check: formulas({ cells: 'B1', like: '=A1*2' }), solve: (session) => enter(session, { B1: '=A1*2' }), after: 'Good.' },
    { id: 'pick', title: '', body: [], check: selected('A1:B1'), solve: (session) => pick(session, 'A1:B1') },
    { id: 'undo', title: '', body: [], check: all(did('shortcut', 'undo'), numbers({ A1: 2 })), solve: () => {} },
  ],
};

const following = (): void => {
  const session = new Session(tiny.workbook());
  const run = new LessonRun(tiny, session);
  let told = 0;
  run.subscribe(() => { told += 1; });
  const stop = run.start();
  assert.equal(run.step?.id, 'read');
  run.next();
  assert.equal(run.phase, 'open');
  pick(session, 'B1');
  session.beginEdit('=A1*');
  assert.equal(run.problem, null, 'nothing is wrong while typing');
  session.cancelEdit();
  enter(session, { C5: 1 });
  assert.equal(run.problem, null, 'an empty answer is not a mistake');
  enter(session, { B1: 4 });
  assert.match(run.problem!, /typed number/);
  enter(session, { B1: '=A1+A1' });
  assert.equal(run.phase, 'done');
  assert.equal(run.goesOn, false, 'there is something to read first');
  assert.equal(run.problem, null);
  session.undo();
  assert.equal(run.phase, 'done', 'done stays done');
  session.redo();
  pick(session, 'A1:B1');
  run.next();
  assert.equal(run.phase, 'already', 'true when it opened, so not done by itself');
  pick(session, 'A1');
  assert.equal(run.phase, 'open');
  pick(session, 'A1:B1');
  assert.equal(run.phase, 'done');
  assert.ok(run.goesOn);
  run.next();
  session.emit({ type: 'shortcut', id: 'undo' });
  assert.equal(run.phase, 'done');
  run.next();
  assert.equal(run.step, null);
  assert.deepEqual(run.progress, { index: 4, outcomes: { double: 'done', pick: 'done', undo: 'done' }, finished: true });
  run.goTo(1);
  assert.equal(run.phase, 'already');
  assert.ok(told > 5);
  stop();
  const before = run.version;
  enter(session, { B1: '' });
  assert.equal(run.version, before, 'stopped');

  // Going on in the middle of an entry, and skipping.
  const other = new Session(tiny.workbook());
  const second = new LessonRun(tiny, other, { index: 1, outcomes: {}, finished: false });
  second.start();
  pick(other, 'B1');
  other.beginEdit('=A1');
  second.next();
  assert.equal(other.textAt(0, 1), '=A1*2', 'skipping does the step');
  assert.deepEqual(second.progress.outcomes, { double: 'skipped' });
  second.back();
  second.next();
  assert.deepEqual(second.progress.outcomes, { double: 'skipped' }, 'looking at it again does not make it done');
  for (let i = 0; i < 5; i += 1) second.showHint();
  assert.equal(second.hints, 3);
  second.solve();
  assert.deepEqual(second.progress.outcomes, { double: 'skipped', pick: 'shown' });
  assert.equal(new LessonRun(tiny, other, { index: 99, outcomes: {}, finished: true }).step, null);
};

const showing = (): void => {
  const check = decimals('A1:A2', 2);
  const session = new Session(workbookOf({ A1: '=1/3', A2: '=2/7' }));
  const now = (): CheckResult => check({ session, events: [] });
  pick(session, 'A1:A2');
  stepDecimals(session, -1);
  assert.deepEqual(now(), { done: false, problem: undefined, progress: '9 decimal places now' });
  while (!now().done) stepDecimals(session, -1);
  assert.equal(session.shownAt(0, 0), '0.33');
  stepDecimals(session, -1);
  assert.match(now().problem!, /`A1` now shows only 1 decimal place/);
  stepDecimals(session, 1);
  assert.ok(now().done);
  pick(session, 'A2');
  stepDecimals(session, 1);
  assert.match(now().problem!, /Only some of the cells changed/);
};

/** A cart at 20 readings per second, with about 1 mm of noise, as the selected interval of a run. */
const rolling = ({ a = 0.8, rest = 0, count = 30, gaps = [], noise = 0.001 }: { a?: number; rest?: number; count?: number; gaps?: number[]; noise?: number } = {}): LessonData => {
  const rng = createRng(1609);
  // Sensor Lab also uses the readings around the interval, so the run goes on for half a second on both sides.
  const around = rest ? 0 : 10;
  const t = Array.from({ length: count + 2 * around }, (_, i) => 1.2 + i * 0.0500003);
  const position = t.map((time, i) => {
    const since = Math.max(0, time - t[0] - rest);
    return gaps.includes(i - around) ? Number.NaN : 0.5 + 0.1 * since + 0.5 * a * since ** 2 + noise * (rng.next() * 2 - 1);
  });
  const inside = (values: number[]): number[] => values.slice(around, around + count);
  const fit = computeFit('linear', inside(t), inside(velocity(t, position)), null)!;
  return { t: inside(t), position: inside(position), labAcceleration: fit.coefficients[1] };
};
const own = (data: LessonData): Lesson => lessonFor(findLesson('motion')!, readRun(writeRun({ id: 'r1', data })));

const RUN_LESSONS: Record<string, Lesson> = {
  clean: own(rolling()),
  gaps: own(rolling({ gaps: [0, 1, 6, 11, 12, 29] })),
  still: own(rolling({ rest: 0.4, noise: 0 })),
  slowing: own(rolling({ a: -0.5 })),
  alone: own({ ...rolling(), labAcceleration: undefined }),
  short: own(rolling({ count: 5 })),
};

const everyLesson = (): void => {
  assert.equal(new Set(LESSONS.map(({ id }) => id)).size, LESSONS.length);
  assert.equal(findLesson('nothing'), null);
  for (const lesson of [...LESSONS, ...Object.values(RUN_LESSONS)]) {
    const name = (id: string): string => `${lesson.id}, ${id}`;
    assert.equal(new Set(lesson.steps.map(({ id }) => id)).size, lesson.steps.length);
    const session = new Session(parseWorkbook(serializeWorkbook(lesson.workbook())));
    const run = new LessonRun(lesson, session);
    run.start();
    for (const step of lesson.steps) {
      const texts = [...step.body, ...(step.hints ?? []), step.after ?? ''];
      for (const text of texts) {
        assert.equal((text.match(/`/g) ?? []).length % 2, 0, `${name(step.id)}: ${text}`);
        for (const [, key] of text.matchAll(/\[\[(.*?)\]\]/g)) assert.ok(/^(Enter|Tab|Delete|Mod|Escape|F\d|Shift|Ctrl|Alt)/.test(key) || SHORTCUTS.some(({ id }) => id === key), `${name(step.id)}: key ${key}`);
      }
      assert.equal(run.step, step);
      if (step.check) {
        assert.equal(run.phase, 'open', `${name(step.id)} is already done when it opens`);
        assert.ok(step.hints && step.solve, `${name(step.id)} has hints and a solution`);
        step.solve(session);
        assert.equal(run.phase, 'done', `${name(step.id)}: ${run.result.problem ?? 'not done'}`);
        assert.equal(session.message, null, name(step.id));
      }
      run.next();
    }
    assert.ok(run.progress.finished);
    // Going through it by skipping leaves the same sheet.
    const skipped = new Session(lesson.workbook());
    const skipping = new LessonRun(lesson, skipped);
    while (skipping.step) skipping.next();
    assert.deepEqual([...skipped.workbook.sheets[0].cells.entries()].sort(), [...session.workbook.sheets[0].cells.entries()].sort(), lesson.id);
  }
};

const describe = (attempt: unknown): string => (typeof attempt === 'function' ? String(attempt) : JSON.stringify(attempt));

/** Tries entries in one step after another. The last of each is right. */
const tryOut = (id: string | Lesson, attempts: Record<string, [Entries | ((session: Session) => void), RegExp | null][]>): void => {
  const lesson = typeof id === 'string' ? findLesson(id)! : id;
  const session = new Session(lesson.workbook());
  const run = new LessonRun(lesson, session);
  run.start();
  for (const step of lesson.steps) {
    for (const [entries, message] of attempts[step.id] ?? []) {
      if (typeof entries === 'function') entries(session);
      else enter(session, entries);
      if (message) {
        assert.equal(run.phase, 'open', `${step.id}: ${describe(entries)}`);
        assert.match(run.problem ?? '(no message)', message, describe(entries));
      } else assert.equal(run.phase, 'done', `${step.id}: ${describe(entries)}: ${run.problem}`);
    }
    run.next();
  }
};

const cellsLesson = (): void => {
  const last = TIMES.at(-1)!;
  const g = '=4*PI()^2*A2/C2^2';
  const column = (col: string, lastRow: number, formula: (row: number) => string): Record<string, string> =>
    Object.fromEntries(Array.from({ length: lastRow - 1 }, (_, i) => [`${col}${i + 2}`, formula(i + 2)]));
  const gs = (lastRow: number): Record<string, string> => column('D', lastRow, (row) => `=4*PI()^2*A${row}/C${row}^2`);
  tryOut('cells', {
    reading: [[{ A6: '1 m', B6: last }, /cell with a unit/], [{ B6: `${last}s`, A6: 1 }, /cell with a unit/], [{ B6: 2 }, /Check the digits/], [{ B6: last }, null]],
    heading: [[{ C1: 'Period' }, /Add the unit/], [{ C1: 'T (s)' }, null]],
    formula: [
      [{ C2: 'B2/10' }, /does not start with `=`/], [{ C2: TIMES[0] / 10 }, /typed number/], [{ C2: `=${TIMES[0]}/10` }, /depend on `B2`/],
      [{ C2: '=B2*10' }, /instead of multiplying/], [{ C2: '=A2/10' }, /is the length/], [{ C2: '=0.1*B2' }, null],
    ],
    drag: [
      [{ C7: '=B7/10', C3: '=B3/10', C4: '=B4/10', C5: '=B5/10', C6: '=B6/10' }, /past the last row.*stop at row 6/], [{ C6: 2.005, C7: '' }, /typed number/],
      [{ C6: '=B5/10' }, /not right/], [{ C6: '=B6/10' }, null],
    ],
    correct: [[{ B3: 12.56 }, /Check the digits/], [{ B3: TIMES[1] }, null]],
    gravity: [
      [{ D2: '=4*PI()^2*A2/C2' }, /not squared/], [{ D2: '=4*PI()^2*A2/C2*C2' }, /then multiplies/], [{ D2: '=4*PI()^2*A2/B2^2' }, /Use the period/],
      [{ D2: '=4*3.14^2*A2/C2^2' }, /not accurate enough for π/], [{ D2: '=4*PI()^2*0.2/C2^2' }, /depend on `A2`/], [{ D2: '=4*PI()^2*A2/0.9^2' }, /depend on `C2`/],
      [{ D2: '=A2*(2*PI()/(B2/10))^2' }, null],
    ],
    double: [
      [{ ...gs(6), D4: '=4*PI()^2*A2/C4^2' }, /not right/], [{ D7: '=4*PI()^2*A7/C7^2', ...gs(6) }, /past the last row/], [{ D3: '=ROUND(4*PI()^2*A3/C3^2,1)', D7: '' }, /rounds too early/], [gs(6), null],
    ],
    decimals: [[column('D', 6, (row) => `=ROUND(4*PI()^2*A${row}/C${row}^2,2)`), /rounds too early/]],
    average: [
      [{ D8: '=SUM(D2:D6)' }, /only adds/], [{ D8: '=AVERAGE(C2:C6)' }, /holds the periods/], [{ D8: '=AVERAGE(D2:D5)' }, /uses `D2:D5`/],
      [{ D8: 9.76 }, /typed number/], [{ D8: 'AVERAGE(D2:D6)' }, /does not start with/], [{ D8: '=(D2+D3+D4+D5+D6)/5' }, null],
    ],
  });
};

const shortcutsLesson = (): void => tryOut('shortcuts', {
  series: [[(s) => fillDown(s, 'A3', 102), /only one cell was selected/], [{ A9: 7 }, /does not fit the pattern|only one cell/], [(s) => fillDown(s, 'A2:A3', 103), /past the last row/],
    [(s) => { s.undo(); fillDown(s, 'A2:A3', 102); }, null]],
  select: [[(s) => { pick(s, 'B2'); s.move('down', { extend: true, jump: true }); }, null]],
  fill: [[{ C2: 'RADIANS(B2)' }, /does not start with/], [{ C2: '=DEGREES(B2)' }, /from radians to degrees/], [{ C2: '=RADIANS(A2)' }, /is the time/], [{ C2: '=B2*PI()/180' }, /no message/],
    [(s) => fillDown(s, 'C2', 102), null]],
  values: [[(s) => { pick(s, 'C1:C102'); s.copy(false); pick(s, 'E1'); s.pasteClip('all'); }, /holds the formula.*wrong column/],
    [(s) => { s.undo(); pick(s, 'C1:C102'); s.copy(false); pick(s, 'E1'); s.pasteClip('values'); }, null]],
});

const constantsLesson = (): void => {
  const fill = (formula: string) => (s: Session): void => { enter(s, { C2: formula }); fillDown(s, 'C2', 6); };
  const table = (formula: string) => (s: Session): void => { enter(s, { B11: formula }); fillRight(s, 'B11', 'D'); fillDown(s, 'B11:D11', 13); };
  tryOut('constants', {
    constant: [[{ F1: '9.81 m/s²' }, /cell with a unit/], [{ F1: 9.18 }, /Check the digits/], [{ F1: 9.81 }, null]],
    predict: [[{ C2: '=2*PI()*SQRT(F1/A2)' }, /upside down/], [{ C2: '=2*PI()*SQRT(A2)/F1' }, /under the square root/], [{ C2: '=SQRT(A2/F1)' }, /before the square root/],
      [{ C2: '=2*PI()*SQRT(A2/9.81)' }, /depend on `F1`/], [{ C2: '=2*PI()*(A2/F1)^0.5' }, /no message/], [(s) => fillDown(s, 'C2', 6), null]],
    dollar: [[fill('=2*PI()*SQRT(A2/F1)'), /`C3` uses `F2` instead of `F1`.*until it reads `\$F\$1`/], [fill('=2*PI()*SQRT($A$2/$F$1)'), /not right/], [fill('=2*PI()*SQRT(A2/F$1)'), null]],
    mixed: [[table('=2*PI()*SQRT(A11/B$10)'), /`C11` uses `B11` instead of `A11`.*`\$A11`/], [table('=2*PI()*SQRT($A11/B10)'), /`B12` uses `B11` instead of `B10`.*`B\$10`/],
      [table('=2*PI()*SQRT($A11/$B$10)'), /Moon’s g/], [table('=SQRT($A11/B$10)*PI()*2'), null]],
  });
};

const trialsLesson = (): void => tryOut('trials', {
  statistics: [
    [{ E1: '=COUNTA(B2:B11)' }, /also counts text/], [{ E1: 9 }, /typed number/], [{ E1: '=COUNT(B1:B11)' }, /no message/],
    [{ E2: '=SUM(B2:B11)/10' }, /Divide by 9/], [{ E2: '=AVERAGE(B2:B10)' }, /uses `B2:B10`/], [{ E2: '=SUM(B2:B11)/E1' }, /no message/],
    [{ E3: '=STDEVP(B2:B11)' }, /divides by N − 1/], [{ E3: '=STDEV.S(B2:B11)' }, null],
  ],
  error: [[{ E4: '=E3/E1' }, /square root of N/], [{ E4: '=E3/3' }, /depend on `E1`/], [{ E4: '=E3/E1^0.5' }, null]],
  g: [[{ E9: '=4*PI()^2*E6/E2' }, /not squared/], [{ E9: '=4*PI()^2*E6/2.004^2' }, /keeps every digit|Use `E2`/], [{ E9: '=E6*(2*PI()/E2)^2' }, null]],
  propagate: [[{ E10: '=E9*(E7/E6+E4/E2)' }, /relative uncertainty twice/], [{ E10: '=E7/E6+2*E4/E2' }, /Multiply it by g/], [{ E10: '=E9*(E7/E6+2*E3/E2)' }, /is the standard deviation/], [{ E10: '=E9*E7/E6+E9*2*E4/E2' }, null]],
  compare: [[{ E12: '=ABS(E9-E11)/E11' }, /Divide by the uncertainty/], [{ E12: '=(E11-E9)/E10' }, /make it positive/], [{ E12: '=ABS(E11-E9)/E10' }, null]],
});

/** Ctrl+click on the heading of a second column. */
const columnsOf = (session: Session, ...cols: number[]): void => {
  const lines = cols.map((col) => ({ r1: 0, r2: session.sheet.rows - 1, c1: col, c2: col }));
  session.select({ ...selectRange(lines[0]), ranges: lines });
};

const motionLesson = (): void => {
  const on = (cells: Entries): Entries => Object.fromEntries(Object.entries(cells).map(([address, input]) => [`cart_run!${address}`, input]));
  const row = (at: number) => (s: Session): void => { pick(s, `cart_run!A${at}:B${at}`); s.deleteLines('row'); };
  const velocity = '=(B4-B2)/(A4-A2)';
  const solve = (id: string) => (s: Session): void => findLesson('motion')!.steps.find((step) => step.id === id)!.solve!(s);
  tryOut('motion', {
    import: [[{ A1: 'Cart on a ramp' }, /own sheet/], [solve('import'), null]],
    clean: [
      [row(1), /still notes/], [row(1), /`B19` still says “no echo”/], [on({ B19: 0 }), /no measured position/], [(s) => { pick(s, 'cart_run!A19:B19'); s.clearSelection(); }, /Row 19 is empty/],
      [row(1), /headings are gone/], [(s) => { s.undo(); pick(s, 'cart_run!A19:B20'); s.deleteLines('row'); }, /missing or changed at row 19/], [(s) => { s.undo(); row(19)(s); }, null],
    ],
    velocity: [
      [on({ C3: velocity }), /no message/], [on({ C1: 'Velocity' }), /Add the unit/], [on({ C3: '=B4-B2/A4-A2', C1: 'v (m/s)' }), /in brackets/], [on({ C3: '=(A4-A2)/(B4-B2)' }), /upside down/],
      [on({ C3: '=(B4-B3)/(A4-A3)' }), /rows 3 and 4/], [on({ C3: '=(B4-B2)/0.1' }), /depend on `A4`/], [on({ C3: '=(B2-B4)/(A2-A4)' }), null],
    ],
    fill: [[(s) => fillDown(s, 'cart_run!C3', 41), /`C41` uses the empty row/], [on({ C41: '' }), null]],
    graph: [
      [(s) => { pick(s, 'cart_run!A1:B41'); addChart(s); }, /y values should come from `C3:C40`/],
      [(s) => { s.undo(); pick(s, 'cart_run!A1:C41'); addChart(s); }, /also shows another series/],
      [(s) => { s.undo(); columnsOf(s, 0, 2); addChart(s); }, null],
    ],
    slope: [
      [on({ C43: '=SLOPE(A12:A31,C12:C31)' }), /y values first/], [on({ C43: '=SLOPE(C3:C40,A3:A40)' }), /before the release/], [on({ C43: '=SLOPE(B12:B31,A12:A31)' }), /slope of position/],
      [on({ C43: '=SLOPE(C12:C30,A12:A30)' }), /uses `C12:C30`/], [on({ C43: '=INDEX(LINEST(C12:C31,A12:A31),1)' }), null],
    ],
  });
};

/** The motion lesson with a student's own run. */
const ownRunLesson = (): void => {
  const steps = (lesson: Lesson): string => lesson.steps.map(({ id }) => id).join(' ');
  const { clean, gaps, still, slowing, alone } = RUN_LESSONS;
  assert.equal(steps(clean), 'velocity fill graph slope compare');
  assert.equal(steps(gaps), 'clean velocity fill graph slope compare');
  assert.equal(steps(alone), 'velocity fill graph slope');
  assert.equal(lessonFor(findLesson('motion')!, null), findLesson('motion'));
  assert.equal(readRun('{'), null);
  assert.ok(runProblem({ t: [0, 1, 2, 3, 4], position: [1, 2, Number.NaN, 4, 5] }));
  assert.equal(runProblem(rolling({ count: 5 })), null);

  // Every digit of the run is in the sheet.
  const run = rolling();
  const start = new Session(clean.workbook());
  assert.equal(start.engine.value(start.activeSheetId, 1, 0), run.t[0]);
  assert.equal(start.engine.value(start.activeSheetId, 30, 1), run.position[29]);
  assert.equal(start.engine.value(start.activeSheetId, 33, 1), run.labAcceleration);

  // The two accelerations agree.
  for (const [name, lesson] of Object.entries({ clean, gaps, slowing })) {
    const session = new Session(lesson.workbook());
    const going = new LessonRun(lesson, session);
    while (going.step) going.next();
    const { rows } = session.engine.usedSize(session.activeSheetId);
    const [found, lab, difference] = [3, 2, 1].map((up) => session.engine.value(session.activeSheetId, rows - up, 1) as number);
    assert.ok(Math.abs(found / lab - 1) < 0.05, `${name}: ${found} and ${lab}`);
    assert.ok(Math.abs(difference - Math.abs(found / lab - 1) * 100) < 1e-9, name);
  }

  const columns: [(s: Session) => void, null] = [(s) => { columnsOf(s, 0, 2); addChart(s); }, null];
  const right = '=(B4-B2)/(A4-A2)';
  const compare: Record<string, [Entries, RegExp | null][]> = {
    compare: [
      [{ B35: '=ABS(B33-B34)/B34' }, /Multiply by 100/], [{ B35: '=ABS(B33-B34)*100' }, /Divide the difference by `B34`/], [{ B35: '=B33/B34*100' }, /before you divide/],
      [{ B35: '=B33-B34/B34*100' }, /in brackets/], [{ B35: 1.5 }, /typed number/], [{ B35: '=(B33-B34)/B34*100' }, null],
    ],
  };
  tryOut(clean, {
    velocity: [
      [{ C1: 'v (m/s)', C3: '=B4-B2/A4-A2' }, /in brackets/], [{ C3: '=(A4-A2)/(B4-B2)' }, /upside down/], [{ C3: '=(B2-B4)/(A4-A2)' }, /sign is wrong/], [{ C3: '=B3/A3' }, /position divided by time/],
      [{ C3: '=(B4-B3)/(A4-A3)' }, /rows 3 and 4/], [{ C3: '=(B3-B2)/(A3-A2)' }, /rows 2 and 3/], [{ C3: right }, null],
    ],
    fill: [[(s) => fillDown(s, 'C3', 31), /`C31` uses the empty row/], [{ C31: '' }, null]],
    graph: [columns],
    slope: [[{ B33: '=SLOPE(A3:A30,C3:C30)' }, /y values first/], [{ B33: '=SLOPE(B3:B30,A3:A30)' }, /slope of position/], [{ B33: '=SLOPE(C3:C29,A3:A29)' }, /uses `C3:C29`/], [{ B33: '=SLOPE(C3:C30,A3:A30)' }, null]],
    ...compare,
  });
  tryOut(clean, { compare: [[{ B35: '=(B34-B33)/B34*100' }, null]] });
  tryOut(slowing, compare);

  // Rows 6, 11 and 12: what was missing at the ends is not there at all.
  const row = (at: number) => (s: Session): void => { pick(s, `A${at}:B${at}`); s.deleteLines('row'); };
  assert.match(gaps.steps[0].body[1], /^Rows 6, 11 and 12 have no position/);
  tryOut(gaps, {
    clean: [
      [row(12), /Row 6 has no position/], [{ B6: 0 }, /no measured position/], [row(6), /Row 10 has no position/], [row(4), /missing or changed at row 4/], [(s) => { s.undo(); row(10)(s); }, null],
    ],
    graph: [columns],
  });

  // At rest every wrong formula gives 0 as well. The advice must still fit what was typed.
  tryOut(still, {
    velocity: [
      [{ C1: 'v (m/s)', C3: '=(B4-B3)/(A4-A3)' }, /rows 3 and 4/], [{ C3: '=(A4-A2)/(B4-B2)' }, /#DIV\/0!/], [{ C3: '=B3/A3' }, /position divided by time/], [{ C3: right }, null],
    ],
  });
  const alike = formulas({ cells: 'D1', like: '=C1', mistakes: [{ like: '=A1', say: 'Not A1.' }, { like: '=B1', say: 'Not B1.' }, { like: '=A1+3', say: 'Not A1 + 3.' }], wrong: 'Look again.' });
  fails(alike, { A1: 2, B1: 2, C1: 5, D1: '=B1' }, /Look again/);
  fails(alike, { A1: 2, B1: 2, C1: 5, D1: '=A1+3' }, /Not A1 \+ 3/);
  passes(either(numbers({ A1: 1 }), numbers({ A1: 2 })), { A1: 2 }, 'the second');
  fails(either(numbers({ A1: 1 }), numbers({ A1: 2 })), { A1: 3 }, /should be `1`/);

  // A long run is still checked quickly after every change.
  const long = own(rolling({ count: 1000, a: 0.01 }));
  const session = new Session(long.workbook());
  const going = new LessonRun(long, session);
  going.next();
  const before = performance.now();
  long.steps[1].solve!(session);
  assert.ok(long.steps[1].check!({ session, events: [] }).done);
  assert.ok(performance.now() - before < 3000, `${performance.now() - before} ms`);
};

const simulationLesson = (): void => {
  const rows = (a: string, b: string, c: string) => (s: Session): void => { enter(s, { A8: a, B8: b, C8: c }); fillDown(s, 'A8:C8', 47); };
  const [time, position, velocity] = ['=A7+$B$1', '=B7+C7*$B$1', '=C7+$B$4*$B$1'];
  tryOut('simulation', {
    start: [[{ A7: 0, B7: '=B3' }, /starting velocity/], [{ B7: '=B2', C7: 2 }, /typed number/], [{ C7: '=B3' }, null]],
    time: [[{ A8: '=A7+0.1' }, /depend on `B1`/], [{ A8: '=A7+B1' }, null]],
    velocity: [[{ C8: '=C7+$B$4' }, /Multiply the acceleration/], [{ C8: '=$B$4*$B$1' }, /only the change/], [{ C8: '=C7-$B$4*$B$1' }, /already negative/], [{ C8: velocity }, null]],
    position: [[{ B8: '=B7+C8*$B$1' }, /new velocity/], [{ B8: '=B7+(C7+C8)/2*$B$1' }, /more accurate/], [{ B8: '=C7*$B$1' }, /only the change|depend on `B7`/], [{ B8: position }, null]],
    fill: [
      [rows('=A7+B1', position, velocity), /`A9` uses `B2` instead of `B1`/], [rows(time, position, '=C7+B4*B1'), /`C9` uses `B5` instead of `B4`/],
      [(s) => { enter(s, { C8: velocity }); fillDown(s, 'A8:C8', 48); }, /past the last row.*stop at row 47/], [(s) => { s.undo(); fillDown(s, 'A8:C8', 47); }, null],
    ],
    graph: [[(s) => { pick(s, 'A6:C47'); addChart(s); }, /also shows another series.*except Position/], [(s) => { s.undo(); pick(s, 'A6:B47'); addChart(s); }, null]],
  });
};

/** What the texts say about the results. */
const statedResults = (): void => {
  const session = new Session(findLesson('trials')!.workbook());
  const run = new LessonRun(findLesson('trials')!, session);
  while (run.step) run.next();
  const value = (row: number): number => session.engine.value(session.activeSheetId, row - 1, 4) as number;
  assert.equal(formatMeasurement({ value: value(2), uncertainty: value(4) }), '2.004 ± 0.004');
  assert.equal(formatMeasurement({ value: value(9), uncertainty: value(10) }), '9.83 ± 0.06');
  const time = { value: value(2), uncertainty: value(4) };
  const squared = combine(time, time, 'multiply');
  assert.ok(Math.abs(combine({ value: 4 * Math.PI ** 2, uncertainty: 4 * Math.PI ** 2 * 0.002 }, squared, 'divide').uncertainty - value(10)) < 1e-9, 'the rule of the uncertainty page');
  assert.ok(value(12) < 1);
  assert.ok(value(4) / value(2) * 2 > value(7) / value(6), 'the period contributes more');

  const done = (id: string): Session => {
    const other = new Session(findLesson(id)!.workbook());
    const going = new LessonRun(findLesson(id)!, other);
    while (going.step) going.next();
    return other;
  };
  const cart = done('motion');
  assert.equal((cart.engine.value(cart.activeSheetId, 42, 2) as number).toFixed(1), '0.8');
  const launch = done('simulation');
  const positions = Array.from({ length: 41 }, (_, i) => launch.engine.value(launch.activeSheetId, 6 + i, 1) as number);
  assert.equal(launch.shownAt(46, 0), '4.0');
  assert.equal(launch.shownAt(46, 1), '0.20');
  assert.ok(Math.abs(Math.max(...positions) - 2) < 0.15);
};

export const runLessonTests = (): void => {
  checking();
  showing();
  following();
  everyLesson();
  cellsLesson();
  shortcutsLesson();
  constantsLesson();
  trialsLesson();
  motionLesson();
  ownRunLesson();
  simulationLesson();
  statedResults();
};
