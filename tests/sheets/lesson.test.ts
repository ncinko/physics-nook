/** Lessons: the checks, following a lesson, and every lesson the right way, another way and the wrong way. */
import assert from 'node:assert/strict';
import { combine, formatMeasurement } from '../../src/lib/measurement/uncertainty.ts';
import { enter, fillDown, fillRight, pick, showDecimals } from '../../src/lib/sheets/lessons/build.ts';
import { stepDecimals } from '../../src/lib/sheets/formatting.ts';
import type { Entries } from '../../src/lib/sheets/lessons/build.ts';
import { all, decimals, did, formulas, heading, numbers, selected } from '../../src/lib/sheets/lessons/checks.ts';
import { LESSONS, findLesson } from '../../src/lib/sheets/lessons/index.ts';
import { TIMES } from '../../src/lib/sheets/lessons/pendulum.ts';
import { LessonRun } from '../../src/lib/sheets/lessons/run.ts';
import type { Check, CheckResult, Lesson } from '../../src/lib/sheets/lessons/types.ts';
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
  fails(speed, { ...RUNS, C2: '2.4 m/s' }, /With a unit in it/);
  fails(speed, { ...RUNS, C2: '=B2/A2' }, /Upside down/);
  fails(speed, { ...RUNS, C2: '=ROUND(A2/B2,1)', C3: '=ROUND(A3/B3,1)', C4: '=ROUND(A4/B4,1)' }, /rounds too early/);
  fails(speed, { ...RUNS, C2: '=A2/0.5', C3: '=A3/B3', C4: '=A4/B4' }, /`C2` is right for now, but would be wrong if `B2` changed/);
  fails(speed, { ...RUNS, C2: '=1.2/B2', C3: '=A3/B3', C4: '=A4/B4' }, /if `A2` changed/);
  fails(speed, { ...RUNS, C2: '=A2/Z2' }, /#DIV\/0!/);
  fails(speed, { ...RUNS, C2: '=A2+B2' }, /not right yet/);
  // Text in an input is the input's problem, and must not stop the check from answering.
  assert.equal(look(speed, { ...RUNS, A3: 'x', C2: '=A2/B2' }).done, false);

  const fall = formulas({ cells: 'C2:C4', like: '=A2/$F$1' });
  passes(fall, { ...RUNS, C2: '=A2/F$1', C3: '=A3/F$1', C4: '=A4/F$1' }, 'only the row needs a $');
  fails(fall, { ...RUNS, C2: '=A2/F1', C3: '=A3/F2', C4: '=A4/F3' }, /`C3` points at `F2`, not `F1`.*until it reads `\$F\$1`/);
  fails(fall, { ...RUNS, C2: '=A2/9.81', C3: '=A3/9.81', C4: '=A4/9.81' }, /would be wrong if `F1` changed/);

  const mean = formulas({ cells: 'B6', like: '=AVERAGE(B2:B4)' });
  passes(mean, { ...RUNS, B6: '=SUM(B2:B4)/COUNT(B2:B4)' }, 'another way to an average');
  passes(mean, { ...RUNS, B6: '=(B2+B3+B4)/3' }, 'cell by cell');
  passes(mean, { ...RUNS, B6: '=AVERAGE(B1:B4)' }, 'a heading in the range does no harm');
  fails(mean, { ...RUNS, B6: '=AVERAGE(B2:B3)' }, /uses `B2:B3`, but the readings are in `B2:B4`/);
  // The same average by chance.
  fails(mean, { ...RUNS, B3: 0.8, B6: '=AVERAGE(B2,B4)' }, /would be wrong if `B2:B4` changed/);

  const area = formulas({ cells: 'C2', like: '=PI()*A2^2' });
  fails(area, { ...RUNS, C2: '=3.14*A2^2' }, /π rounded too early/);

  const typed = numbers({ A6: 1.5, B6: 20 });
  passes(typed, { A6: '1.50', B6: 20 }, 'numbers');
  fails(typed, { A6: '1.5 m', B6: 20 }, /With a unit in it/);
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

const everyLesson = (): void => {
  assert.equal(new Set(LESSONS.map(({ id }) => id)).size, LESSONS.length);
  assert.equal(findLesson('nothing'), null);
  for (const lesson of LESSONS) {
    const name = (id: string): string => `${lesson.id}, ${id}`;
    assert.equal(new Set(lesson.steps.map(({ id }) => id)).size, lesson.steps.length);
    const session = new Session(parseWorkbook(serializeWorkbook(lesson.workbook())));
    const run = new LessonRun(lesson, session);
    run.start();
    for (const step of lesson.steps) {
      const texts = [...step.body, ...(step.hints ?? []), step.after ?? ''];
      for (const text of texts) {
        assert.equal((text.match(/`/g) ?? []).length % 2, 0, `${name(step.id)}: ${text}`);
        for (const [, key] of text.matchAll(/\[\[(.*?)\]\]/g)) assert.ok(/^(Enter|Tab|Delete|Mod\+|Escape|F\d|Shift|Ctrl|Alt)/.test(key) || SHORTCUTS.some(({ id }) => id === key), `${name(step.id)}: key ${key}`);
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
const tryOut = (id: string, attempts: Record<string, [Entries | ((session: Session) => void), RegExp | null][]>): void => {
  const lesson = findLesson(id)!;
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
    reading: [[{ A6: '1 m', B6: last }, /With a unit in it/], [{ B6: `${last}s`, A6: 1 }, /With a unit in it/], [{ B6: 2 }, /Check the digits/], [{ B6: last }, null]],
    heading: [[{ C1: 'Period' }, /Add the unit/], [{ C1: 'T (s)' }, null]],
    formula: [
      [{ C2: 'B2/10' }, /does not start with `=`/], [{ C2: TIMES[0] / 10 }, /typed number/], [{ C2: `=${TIMES[0]}/10` }, /would be wrong if `B2` changed/],
      [{ C2: '=B2*10' }, /That multiplies/], [{ C2: '=A2/10' }, /is the length/], [{ C2: '=0.1*B2' }, null],
    ],
    point: [[{ C3: '=B2/10' }, /time from row 2/], [{ C3: '=B3/10' }, null]],
    drag: [
      [{ C7: '=B7/10', C4: '=B4/10', C5: '=B5/10', C6: '=B6/10' }, /past the last reading.*stop at row 6/], [{ C6: 2.005, C7: '' }, /typed number/],
      [{ C6: '=B5/10' }, /not right yet/], [{ C6: '=B6/10' }, null],
    ],
    correct: [[{ B3: 12.56 }, /Check the digits/], [{ B3: TIMES[1] }, null]],
    gravity: [
      [{ D2: '=4*PI()^2*A2/C2' }, /not squared/], [{ D2: '=4*PI()^2*A2/C2*C2' }, /from left to right/], [{ D2: '=4*PI()^2*A2/B2^2' }, /needs one period/],
      [{ D2: '=4*3.14^2*A2/C2^2' }, /π rounded too early/], [{ D2: '=4*PI()^2*0.2/C2^2' }, /if `A2` changed/], [{ D2: '=4*PI()^2*A2/0.9^2' }, /if `C2` changed/],
      [{ D2: '=A2*(2*PI()/(B2/10))^2' }, null],
    ],
    double: [
      [{ ...gs(6), D4: '=4*PI()^2*A2/C4^2' }, /not right yet/], [{ D7: '=4*PI()^2*A7/C7^2', ...gs(6) }, /past the last reading/], [{ D3: '=ROUND(4*PI()^2*A3/C3^2,1)', D7: '' }, /rounds too early/], [gs(6), null],
    ],
    decimals: [[column('D', 6, (row) => `=ROUND(4*PI()^2*A${row}/C${row}^2,2)`), /rounds too early/]],
    average: [
      [{ D8: '=SUM(D2:D6)' }, /That is the sum/], [{ D8: '=AVERAGE(C2:C6)' }, /averages the periods/], [{ D8: '=AVERAGE(D2:D5)' }, /uses `D2:D5`/],
      [{ D8: 9.76 }, /typed number/], [{ D8: 'AVERAGE(D2:D6)' }, /does not start with/], [{ D8: '=(D2+D3+D4+D5+D6)/5' }, null],
    ],
  });
};

const shortcutsLesson = (): void => tryOut('shortcuts', {
  series: [[(s) => fillDown(s, 'A3', 102), /only one cell was selected/], [{ A9: 7 }, /does not fit the pattern|only one cell/], [(s) => fillDown(s, 'A2:A3', 103), /past the last reading/],
    [(s) => { s.undo(); fillDown(s, 'A2:A3', 102); }, null]],
  jump: [[(s) => { pick(s, 'B2'); s.move('down', { jump: true }); }, null]],
  select: [[(s) => { pick(s, 'B2'); s.move('down', { extend: true, jump: true }); }, null]],
  fill: [[{ C2: 'RADIANS(B2)' }, /does not start with/], [{ C2: '=DEGREES(B2)' }, /other way/], [{ C2: '=RADIANS(A2)' }, /is the time|if `B2` changed/], [{ C2: '=B2*PI()/180' }, /no message/],
    [(s) => fillDown(s, 'C2', 102), null]],
  undo: [[(s) => { pick(s, 'B2:B102'); s.clearSelection(); }, /not back yet|no message/], [(s) => s.undo(), null]],
  values: [[(s) => { pick(s, 'C1:C102'); s.copy(false); pick(s, 'E1'); s.pasteClip('all'); }, /holds the formula.*Its reference moved/],
    [(s) => { s.undo(); pick(s, 'C1:C102'); s.copy(false); pick(s, 'E1'); s.pasteClip('values'); }, null]],
});

const constantsLesson = (): void => {
  const fill = (formula: string) => (s: Session): void => { enter(s, { C2: formula }); fillDown(s, 'C2', 6); };
  const table = (formula: string) => (s: Session): void => { enter(s, { B11: formula }); fillRight(s, 'B11', 'D'); fillDown(s, 'B11:D11', 13); };
  tryOut('constants', {
    constant: [[{ F1: '9.81 m/s²' }, /With a unit in it/], [{ F1: 9.18 }, /Check the digits/], [{ F1: 9.81 }, null]],
    predict: [[{ C2: '=2*PI()*SQRT(F1/A2)' }, /upside down/], [{ C2: '=2*PI()*SQRT(A2)/F1' }, /under the root/], [{ C2: '=SQRT(A2/F1)' }, /in front of the root/],
      [{ C2: '=2*PI()*SQRT(A2/9.81)' }, /if `F1` changed/], [{ C2: '=2*PI()*(A2/F1)^0.5' }, null]],
    dollar: [[fill('=2*PI()*SQRT(A2/F1)'), /`C3` points at `F2`, not `F1`.*until it reads `\$F\$1`/], [fill('=2*PI()*SQRT($A$2/$F$1)'), /not right yet/], [fill('=2*PI()*SQRT(A2/F$1)'), null]],
    moon: [[{ F1: 1.63 }, /Check the digits/], [{ F1: 1.62 }, null]],
    name: [[(s) => { enter(s, { F1: 9.81 }); pick(s, 'F1'); s.defineName('grav'); }, /is called `grav` now/], [(s) => { pick(s, 'F2'); s.defineName('g'); }, /belongs to `F2`/],
      [(s) => { pick(s, 'F1'); s.defineName('g'); }, null]],
    use: [[fill('=2*PI()*SQRT(A2/$F$1)'), /still use the address/], [fill('=2*PI()*SQRT(A2/g)'), null]],
    mixed: [[table('=2*PI()*SQRT(A11/B$10)'), /`C11` points at `B11`, not `A11`.*`\$A11`/], [table('=2*PI()*SQRT($A11/B10)'), /`B12` points at `B11`, not `B10`.*`B\$10`/],
      [table('=2*PI()*SQRT($A11/$B$10)'), /Moon’s g/], [table('=SQRT($A11/B$10)*PI()*2'), null]],
  });
};

const trialsLesson = (): void => tryOut('trials', {
  count: [[{ E1: '=COUNTA(B2:B11)' }, /counts everything/], [{ E1: 9 }, /typed number/], [{ E1: '=COUNT(B1:B11)' }, null]],
  average: [[{ E2: '=SUM(B2:B11)/10' }, /only 9 trials/], [{ E2: '=AVERAGE(B2:B10)' }, /uses `B2:B10`/], [{ E2: '=SUM(B2:B11)/E1' }, null]],
  spread: [[{ E3: '=STDEVP(B2:B11)' }, /divides by N − 1/], [{ E3: '=STDEV.S(B2:B11)' }, null]],
  error: [[{ E4: '=E3/E1' }, /square root of N/], [{ E4: '=E3/3' }, /if `E1` changed|not right|would be wrong/], [{ E4: '=E3/E1^0.5' }, null]],
  round: [[{ E2: '=ROUND(AVERAGE(B2:B11),3)' }, /rounds too early/], [(s) => { enter(s, { E2: '=AVERAGE(B2:B11)' }); showDecimals(s, 'E2', 2); }, /only 2 decimal places/],
    [(s) => { showDecimals(s, 'E2', 3); showDecimals(s, 'E4', 3); }, null]],
  g: [[{ E9: '=4*PI()^2*E6/E2' }, /not squared/], [{ E9: '=4*PI()^2*E6/2.004^2' }, /rounded period/], [{ E9: '=E6*(2*PI()/E2)^2' }, null]],
  propagate: [[{ E10: '=E9*(E7/E6+E4/E2)' }, /counts twice/], [{ E10: '=E7/E6+2*E4/E2' }, /Multiply it by g/], [{ E10: '=E9*(E7/E6+2*E3/E2)' }, /spread of one reading/], [{ E10: '=E9*E7/E6+E9*2*E4/E2' }, null]],
  compare: [[{ E12: '=ABS(E9-E11)/E11' }, /Divide by the uncertainty/], [{ E12: '=(E11-E9)/E10' }, /sign should go/], [{ E12: '=ABS(E11-E9)/E10' }, null]],
});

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
  statedResults();
};
