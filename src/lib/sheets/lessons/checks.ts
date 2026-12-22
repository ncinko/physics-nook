/**
 * Checks for lesson steps. They look at what a sheet works out and at how it
 * does so, never at the exact text of a formula, so any valid way passes.
 */
import { cellKey, cellName, intersects, rangeName } from '../address.ts';
import { readChart } from '../chartData.ts';
import type { ChartData } from '../chartData.ts';
import type { Chart } from '../chartTypes.ts';
import { displayText } from '../display.ts';
import type { CellPos, CellRange } from '../address.ts';
import { Engine } from '../engine.ts';
import { tokenize } from '../parser.ts';
import type { RefNode } from '../parser.ts';
import { refRange, refText, shiftFormula, toR1C1 } from '../rewrite.ts';
import { lastRange } from '../selection.ts';
import type { Session } from '../session.ts';
import { explainError, isArray, isError } from '../values.ts';
import type { Scalar } from '../values.ts';
import { copySheet } from '../workbook.ts';
import type { Workbook } from '../workbook.ts';
import { locate } from './build.ts';
import type { Check, CheckResult } from './types.ts';

const DONE: CheckResult = { done: true };
const no = (problem?: string, progress?: string): CheckResult => ({ done: false, problem, progress });

const same = (value: Scalar, expected: Scalar): boolean =>
  typeof value === 'number' && typeof expected === 'number'
    ? Math.abs(value - expected) <= 1e-9 * Math.max(Math.abs(expected), 1e-12)
    : typeof value === 'string' && typeof expected === 'string' ? value.trim().toLowerCase() === expected.trim().toLowerCase() : value === expected;

const code = (text: string): string => `\`${text}\``;
/** "A1" out of "Data!A1". */
const local = (cells: string): string => cells.replace(/^.*!/, '');

/** What is wrong with text where a number should be; null when it is just some text. */
const textProblem = (name: string, text: string): string | null => {
  if (/^[^=]*(\$?[A-Z]{1,2}\$?\d+)\s*[-+*/^]|^[^=]*[-+*/^]\s*\$?[A-Z]{1,2}\$?\d+|^[A-Z]+\(/i.test(text)) return `${code(name)} shows the formula as text because it does not start with ${code('=')}. Type ${code(`=${text.trim()}`)}.`;
  if (/^\s*[-+]?[\d.,]+\s*[a-zµ°%/]/i.test(text)) return `${code(name)} holds ${code(text)}. A cell with a unit is text and cannot be used in calculations. Type only the number.`;
  return null;
};

const refsIn = (formula: string): RefNode[] => tokenize(formula).flatMap(({ ref }) => ref ?? []);

const cellsOf = ({ r1, c1, r2, c2 }: CellRange): CellPos[] => {
  const cells: CellPos[] = [];
  for (let row = r1; row <= r2; row += 1) for (let col = c1; col <= c2; col += 1) cells.push({ row, col });
  return cells;
};

const copyOf = (workbook: Workbook): Workbook => ({ ...workbook, sheets: workbook.sheets.map((sheet) => copySheet(sheet)), names: [...workbook.names] });

/** The typed numbers that a range gets its values from, through any formulas between. */
const inputsOf = (engine: Engine, homeId: string, range: CellRange): { sheetId: string; pos: CellPos }[] => {
  const { workbook } = engine;
  const found: { sheetId: string; pos: CellPos }[] = [];
  const seen = new Set<string>();
  const visit = (sheetId: string, area: CellRange): void => {
    const sheet = workbook.sheets.find(({ id }) => id === sheetId);
    if (!sheet) return;
    const used = engine.usedSize(sheetId);
    for (const pos of cellsOf({ ...area, r2: Math.min(area.r2, used.rows - 1), c2: Math.min(area.c2, used.cols - 1) })) {
      const key = `${sheetId} ${cellKey(pos.row, pos.col)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const cell = sheet.cells.get(cellKey(pos.row, pos.col));
      if (typeof cell?.v === 'number') found.push({ sheetId, pos });
      const formula = cell?.f ?? (cell ? undefined : spillFormula(sheetId, pos));
      if (!formula) continue;
      for (const ref of refsIn(formula)) {
        const home = ref.sheet === undefined ? sheetId : workbook.sheets.find(({ name }) => name.toLowerCase() === ref.sheet!.toLowerCase())?.id;
        if (home) visit(home, refRange(ref));
      }
      for (const { name, sheetId: home, range: named } of workbook.names) {
        if (named && tokenize(formula).some(({ text }) => text.toLowerCase() === name.toLowerCase())) visit(home, named);
      }
    }
  };
  const spillFormula = (sheetId: string, { row, col }: CellPos): string | undefined => {
    const spill = engine.spillAt(sheetId, row, col);
    return spill ? workbook.sheets.find(({ id }) => id === sheetId)?.cells.get(cellKey(spill.row, spill.col))?.f : undefined;
  };
  visit(homeId, range);
  return found;
};

interface Mistake {
  like: string;
  say: string;
}

interface FormulaCheck {
  /** Where the answers go. */
  cells: string;
  /** A formula that is right for the first of them. It is filled to the others. */
  like: string;
  /** Wrong formulas people write, and what to say about each. */
  mistakes?: Mistake[];
  /** Said when nothing more exact is known. */
  wrong?: string;
}

/**
 * The cells have the right values, and get them from the right cells. To tell a
 * formula from a typed answer, the inputs are changed in a copy of the workbook:
 * the answers must follow.
 */
export const formulas = ({ cells, like, mistakes = [], wrong }: FormulaCheck): Check => ({ session }) => {
  const { engine, workbook } = session;
  const { sheetId, range } = locate(workbook, cells);
  const sheet = workbook.sheets.find(({ id }) => id === sheetId);
  if (!sheet) return no('The sheet this step needs is gone. Bring it back with Undo.');
  const targets = cellsOf(range);
  const [first] = targets;
  const expect = (on: Engine, formula: string, { row, col }: CellPos): Scalar => {
    const value = on.evaluateFormula(shiftFormula(formula, row - first.row, col - first.col), sheetId, row, col);
    return isArray(value) ? (value.data[0] ?? null) : value;
  };
  /** What to say about a value. Two mistakes can give the same value when readings hardly change; then neither is named. */
  const mistakeAt = (on: Engine, value: Scalar, pos: CellPos): string | undefined => {
    const found = mistakes.filter((mistake) => same(value, expect(on, mistake.like, pos)));
    return found.length === 1 ? found[0].say : undefined;
  };
  let right = 0;
  let problem: string | undefined;

  for (const pos of targets) {
    const { row, col } = pos;
    const value = engine.value(sheetId, row, col);
    if (value === null) continue;
    const name = cellName(row, col);
    const cell = sheet.cells.get(cellKey(row, col));
    const formula = cell?.f;
    const wanted = expect(engine, like, pos);
    if (cell?.v !== undefined) {
      if (typeof cell.v === 'string') problem ??= textProblem(name, cell.v) ?? `${code(name)} holds text. Start the formula with ${code('=')}.`;
      else problem ??= `${code(name)} holds a typed number. Use a formula, so that it updates when the data changes.`;
      continue;
    }
    if (same(value, wanted)) {
      right += 1;
      continue;
    }
    problem ??= (() => {
      const found = mistakeAt(engine, value, pos);
      if (found) return found;
      const moved = formula && movedReference(formula, sheet.cells.get(cellKey(first.row, first.col))?.f, like, pos, first);
      if (moved) return moved;
      if (isError(value)) return `${code(name)} shows ${code(value.code)}. ${explainError(value).cause}`;
      if (typeof value === 'number' && typeof wanted === 'number') {
        if (/3\.14/.test(formula ?? '') && /PI\(/.test(like)) return `${code('3.14')} is not accurate enough for π. Use ${code('PI()')}.`;
        if (/ROUND|TRUNC|INT\(|TEXT\(/i.test(formula ?? '') && Math.abs(value - wanted) <= 0.1 * Math.abs(wanted)) return `${code(name)} rounds too early. Remove the rounding from the formula.`;
      }
      const range = formula && wrongRange(formula, shiftFormula(like, row - first.row, col - first.col));
      if (range) return range;
      return wrong ?? `${code(name)} is not right. Click it and check each reference in its formula.`;
    })();
  }
  const progress = targets.length > 1 && right > 0 ? `${right} of ${targets.length} cells` : undefined;
  if (right < targets.length) return no(problem, progress);

  // Right for these numbers. Is it still right for others?
  const lastRefs = targets.map(({ row, col }) => refsIn(shiftFormula(like, row - first.row, col - first.col)));
  for (let i = 0; i < lastRefs[0].length; i += 1) {
    const copy = new Engine(copyOf(workbook));
    const inputs = new Map(targets.flatMap((_, t) => {
      const ref = lastRefs[t][i];
      const home = ref.sheet === undefined ? sheetId : workbook.sheets.find(({ name }) => name.toLowerCase() === ref.sheet!.toLowerCase())?.id;
      return home ? inputsOf(engine, home, refRange(ref)).map((input) => [`${input.sheetId} ${cellKey(input.pos.row, input.pos.col)}`, input] as const) : [];
    }));
    let step = 0;
    copy.apply({
      type: 'batch',
      commands: [...inputs.values()].map(({ sheetId: home, pos }) => {
        const cell = copy.workbook.sheets.find(({ id }) => id === home)!.cells.get(cellKey(pos.row, pos.col))!;
        // Each by its own amount, so that a reading left out of a sum shows.
        step += 1;
        return { type: 'setCells', sheetId: home, cells: [{ ...pos, cell: { ...cell, v: (cell.v as number) * (1.17 + 0.013 * step) + 0.011 * step } }] } as const;
      }),
    });
    // A count does not follow the values, only how many there are.
    const [pointed] = cellsOf(refRange(lastRefs[0][i]));
    const last = [...inputs.values()].at(-1);
    if (last && lastRefs[0][i].b === undefined && same(copy.value(sheetId, pointed.row, pointed.col), engine.value(sheetId, pointed.row, pointed.col))) {
      copy.apply({ type: 'setCells', sheetId: last.sheetId, cells: [{ ...last.pos, cell: null }] });
    }
    const stuck = targets.findIndex((pos) => !same(copy.value(sheetId, pos.row, pos.col), expect(copy, like, pos)));
    if (stuck < 0) continue;
    const target = cellName(targets[stuck].row, targets[stuck].col);
    const source = rangeName(refRange(lastRefs[stuck][i]));
    const formula = sheet.cells.get(cellKey(targets[stuck].row, targets[stuck].col))?.f ?? '';
    const isUsed = refsIn(formula).some((ref) => rangeName(refRange(ref)) === source);
    return no(
      // A wrong formula that is right for these numbers by chance shows itself now.
      mistakeAt(copy, copy.value(sheetId, targets[stuck].row, targets[stuck].col), targets[stuck])
      ?? (source.includes(':') ? wrongRange(formula, shiftFormula(like, targets[stuck].row - first.row, targets[stuck].col - first.col)) : null)
      ?? (isUsed ? wrong : undefined)
      ?? `${code(target)} does not depend on ${code(source)}. Refer to ${code(source)} in the formula instead of typing its value.`,
      progress,
    );
  }
  return DONE;
};

/** A formula that was right in its first cell, and went wrong when filled because a reference had no $. */
const movedReference = (formula: string, firstFormula: string | undefined, like: string, pos: CellPos, first: CellPos): string | null => {
  if (!firstFormula || (pos.row === first.row && pos.col === first.col) || toR1C1(formula, pos.row, pos.col) !== toR1C1(firstFormula, first.row, first.col)) return null;
  const [now, before] = [refsIn(formula), refsIn(firstFormula)];
  const wanted = refsIn(shiftFormula(like, pos.row - first.row, pos.col - first.col));
  for (const [i, fixed] of refsIn(like).entries()) {
    if (!fixed.a.absRow && !fixed.a.absCol) continue;
    const at = before.findIndex(({ a }) => a.row === fixed.a.row && a.col === fixed.a.col);
    if (at < 0 || !now[at] || (now[at].a.row === wanted[i].a.row && now[at].a.col === wanted[i].a.col)) continue;
    return `${code(cellName(pos.row, pos.col))} uses ${code(refText(now[at]))} instead of ${code(rangeName(refRange(wanted[i])))}, because the reference changed when you filled the formula. In ${code(cellName(first.row, first.col))}, put the cursor on it, press [[F4]] until it reads ${code(refText(fixed))}, and fill again.`;
  }
  return null;
};

const wrongRange = (formula: string, like: string): string | null => {
  const isWide = ({ b }: RefNode): boolean => b !== undefined;
  const mine = refsIn(formula).filter(isWide).map(refRange);
  for (const wanted of refsIn(like).filter(isWide).map(refRange)) {
    if (mine.some((range) => rangeName(range) === rangeName(wanted))) continue;
    const near = mine.find((range) => intersects(range, wanted));
    if (near) return `The formula uses ${code(rangeName(near))}, but the readings are in ${code(rangeName(wanted))}.`;
  }
  return null;
};

/** Numbers to be typed in. */
export const numbers = (wanted: Record<string, number>): Check => ({ session }) => {
  let right = 0;
  let problem: string | undefined;
  const all = Object.entries(wanted);
  for (const [address, number] of all) {
    const { sheetId, range: { r1, c1 } } = locate(session.workbook, address);
    const value = session.engine.value(sheetId, r1, c1);
    if (same(value, number)) right += 1;
    else if (typeof value === 'string') problem ??= textProblem(address, value) ?? `${code(address)} holds text. Type the number ${code(String(number))}.`;
    else if (value !== null) problem ??= `${code(address)} should be ${code(String(number))}. Check the digits.`;
  }
  return right === all.length ? DONE : no(problem, all.length > 1 && right ? `${right} of ${all.length} cells` : undefined);
};

/** A heading that names a quantity and gives its unit in brackets. */
export const heading = (address: string, quantity: RegExp, unit: RegExp, example: string): Check => ({ session }) => {
  const { sheetId, range: { r1, c1 } } = locate(session.workbook, address);
  const name = code(local(address));
  const value = session.engine.value(sheetId, r1, c1);
  if (value === null) return no();
  const text = typeof value === 'string' ? value : '';
  if (!quantity.test(text)) return no(`Name the quantity in ${name}, as in ${code(example)}.`);
  const inBrackets = /[([]([^)\]]*)[)\]]/.exec(text)?.[1];
  if (inBrackets !== undefined && unit.test(inBrackets.trim())) return DONE;
  return no(inBrackets === undefined ? `Add the unit in brackets, as in ${code(example)}.` : `Check the unit in ${name}. It should read like ${code(example)}.`);
};

/** A filled column stops at the end of the data: this cell, just below it, is still empty. */
export const stopsBefore = (address: string): Check =>
  empty([address], (name) => `You filled past the last row: ${code(name)} should be empty. Press [[undo]] and stop at row ${Number(name.replace(/\D/g, '')) - 1}.`);

/** Numbers are shown with this many decimal places. */
export const decimals = (cells: string, places: number): Check => ({ session }) => {
  const { sheetId, range } = locate(session.workbook, cells);
  const sheet = session.workbook.sheets.find(({ id }) => id === sheetId);
  const targets = cellsOf(range);
  const shown = targets.map(({ row, col }) => {
    const text = displayText(session.engine.value(sheetId, row, col), sheet?.cells.get(cellKey(row, col))?.style?.numberFormat);
    return text.split('.')[1]?.length ?? 0;
  });
  const right = shown.filter((count) => count === places).length;
  if (right === targets.length) return DONE;
  const few = shown.findIndex((count) => count < places);
  if (few >= 0) return no(`${code(cellName(targets[few].row, targets[few].col))} now shows ${shown[few] === 1 ? 'only 1 decimal place' : `only ${shown[few]} decimal places`}. Click Increase decimal places until there are ${places}.`);
  if (right) return no(`Only some of the cells changed. Select all of ${code(local(cells))}, then click the button.`);
  return no(undefined, shown.every((count) => count === shown[0]) ? `${shown[0]} decimal places now` : undefined);
};

/** These cells hold typed values, not formulas: a number for each, or a problem when one is off. */
export const typedNumbers = (cells: string, want: (index: number) => number, problem: (name: string, value: Scalar, formula: string | undefined) => string): Check => ({ session }) => {
  const { sheetId, range } = locate(session.workbook, cells);
  const sheet = session.workbook.sheets.find(({ id }) => id === sheetId);
  const targets = cellsOf(range);
  let right = 0;
  let wrong: string | undefined;
  targets.forEach(({ row, col }, i) => {
    const value = session.engine.value(sheetId, row, col);
    const formula = sheet?.cells.get(cellKey(row, col))?.f;
    if (value === null) return;
    if (formula === undefined && typeof value === 'number' && Math.abs(value - want(i)) < 1e-9) right += 1;
    else wrong ??= problem(cellName(row, col), value, formula);
  });
  return right === targets.length ? DONE : no(wrong, right ? `${right} of ${targets.length} cells` : undefined);
};

/** These cells are empty. */
export const empty = (addresses: string[], problem: (name: string) => string): Check => ({ session }) => {
  const full = addresses.find((address) => {
    const { sheetId, range: { r1, c1 } } = locate(session.workbook, address);
    return session.engine.value(sheetId, r1, c1) !== null;
  });
  return full === undefined ? DONE : no(problem(local(full)));
};

/** A cell has something in it. */
export const filled = (address: string, problem?: string): Check => ({ session }) => {
  const { sheetId, range: { r1, c1 } } = locate(session.workbook, address);
  return session.engine.value(sheetId, r1, c1) === null ? no(problem) : DONE;
};

/** Looks at every chart. One that passes is enough; otherwise the newest says what is wrong. */
const anyChart = (look: (chart: Chart, data: ChartData, session: Session) => string | null): Check => ({ session }) => {
  const results = session.workbook.sheets.flatMap((sheet) => sheet.charts.map((chart) => look(chart, readChart(session.engine, sheet.id, chart), session)));
  return results.includes(null) ? DONE : no(results.at(-1) || undefined);
};

const valuesIn = (session: Session, cells: string): Scalar[] => {
  const { sheetId, range } = locate(session.workbook, cells);
  return cellsOf(range).map(({ row, col }) => session.engine.value(sheetId, row, col));
};
const sameList = (values: readonly number[], wanted: readonly Scalar[]): boolean => values.length === wanted.length && values.every((value, i) => same(value, wanted[i]));

/** A scatter chart of one column against another, without the headings: { x: 'A2:A6', y: 'B2:B6' }. */
export const scatterOf = ({ x, y }: { x: string; y: string }): Check => anyChart((chart, data, session) => {
  const [first, ...others] = data.series;
  if (!first) return 'This chart has no data. Delete it, select the cells, and insert a chart again.';
  const [xs, ys] = [valuesIn(session, x), valuesIn(session, y)];
  const [xName, yName] = [x, y].map((cells) => code(local(cells)));
  if (chart.type !== 'scatter') return 'Choose Scatter chart as the chart type, at the top of Setup.';
  const shown = data.series.find(({ points }) => sameList(points.map((point) => point.y), ys));
  if (!shown) {
    if (sameList(first.points.map((point) => point.y), xs) && sameList(first.points.map((point) => point.x), ys)) return `The axes are swapped. Put ${xName} on the x axis.`;
    return first.points.length < ys.length && first.points.every((point) => ys.some((value) => same(point.y, value)))
      ? `The chart shows ${first.points.length} of the ${ys.length} points. The y values are in ${yName}.`
      : `The y values should come from ${yName}.`;
  }
  if (!sameList(shown.points.map((point) => point.x), xs)) return `The x values should come from ${xName}.`;
  return others.length ? `The chart also shows ${others.length === 1 ? 'another series' : 'other series'}. In Setup, remove every series except ${shown.name}.` : null;
});

/** These cells are selected, and nothing else. */
export const selected = (cells: string): Check => ({ session }) => {
  const { sheetId, range } = locate(session.workbook, cells);
  const { ranges } = session.selection;
  if (session.activeSheetId === sheetId && ranges.length === 1 && rangeName(lastRange(session.selection)) === rangeName(range)) return DONE;
  return no();
};

/** Something was used since the step opened: a shortcut, a menu item or button, or a named command such as "fill". */
export const did = (kind: 'shortcut' | 'menu' | 'command', ...ids: string[]): Check => ({ events }) =>
  ({ done: events.some((event) => event.type === kind && ids.includes(event.type === 'command' ? event.name : (event as { id: string }).id)) });

/** One of them is enough. The first says what is wrong. */
export const either = (...checks: Check[]): Check => (context) => {
  const results = checks.map((check) => check(context));
  return results.find(({ done }) => done) ?? results[0];
};

/** All of them at once. The first problem is the one shown. */
export const all = (...checks: Check[]): Check => (context) => {
  const results = checks.map((check) => check(context));
  const open = results.filter(({ done }) => !done);
  return open.length ? no(open.find(({ problem }) => problem)?.problem, open.find(({ progress }) => progress)?.progress) : DONE;
};
