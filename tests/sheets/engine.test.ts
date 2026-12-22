/** Recalculation, spilling, cycles, commands and undo. */
import assert from 'node:assert/strict';
import { MAX_ROWS, cellKey } from '../../src/lib/sheets/address.ts';
import { CommandError, applyCommand } from '../../src/lib/sheets/commands.ts';
import type { CellChange, Command } from '../../src/lib/sheets/commands.ts';
import { DependencyIndex } from '../../src/lib/sheets/dependencyIndex.ts';
import { Engine } from '../../src/lib/sheets/engine.ts';
import { explainError, isError } from '../../src/lib/sheets/values.ts';
import type { CellError } from '../../src/lib/sheets/values.ts';
import { cellFromInput, createSheet, createWorkbook, parseWorkbook, serializeWorkbook } from '../../src/lib/sheets/workbook.ts';
import type { Workbook } from '../../src/lib/sheets/workbook.ts';
import { createRng } from '../../src/lib/shared/rng.ts';
import { FIXED, at, engineOf, plain, typed, workbookOf } from './helpers.ts';

/** Every value on every sheet, for comparing two engines. */
const dump = (engine: Engine): Record<string, unknown> => {
  const values: Record<string, unknown> = {};
  for (const sheet of engine.workbook.sheets) {
    for (let row = 0; row < Math.min(sheet.rows, 40); row += 1) {
      for (let col = 0; col < Math.min(sheet.cols, 20); col += 1) {
        const value = engine.value(sheet.id, row, col);
        if (value !== null) values[`${sheet.name}!${row},${col}`] = isError(value) ? `${value.code} ${value.message}` : value;
      }
    }
  }
  return values;
};
const copy = (workbook: Workbook): Workbook => parseWorkbook(serializeWorkbook(workbook));

const recalculation = (): void => {
  const engine = engineOf({ A1: 2, A2: '=A1*3', A3: '=A2+A1', B1: '=SUM(A1:A3)', C1: 'untouched', C2: '=LEN(C1)' });
  assert.equal(at(engine, 'B1'), 16);
  engine.apply(typed('A1', '10'));
  assert.equal(at(engine, 'B1'), 80);
  assert.equal(engine.lastRunCount, 3, 'only the formulas that depend on A1 run');
  engine.apply(typed('A2', '1'));
  assert.equal(at(engine, 'B1'), 22);

  // Cells typed over, cleared and formatted.
  const undo = engine.apply(typed('A1', ''));
  assert.equal(at(engine, 'B1'), 2);
  engine.apply(undo);
  assert.equal(at(engine, 'B1'), 22);
  engine.apply({ type: 'setCells', sheetId: 's1', cells: [{ row: 0, col: 0, cell: { v: 10, style: { numberFormat: '0.00' } } }] });
  assert.equal(engine.lastRunCount, 0, 'a format does not recalculate anything');

  // Volatile functions run again on every change.
  let calls = 0;
  const random = new Engine(workbookOf({ A1: '=RAND()', A2: '=A1+0' }), { random: () => (calls += 1) });
  random.apply(typed('C9', '1'));
  assert.equal(calls, 2);
  assert.equal(at(random, 'A2'), 2);
  random.recalculate();
  assert.equal(at(random, 'A2'), 3);
};

const cycles = (): void => {
  const engine = engineOf({ A1: '=B1', B1: '=C1+1', C1: '=A1', D1: '=A1', E1: '=E1', F1: '=IFERROR(C1,"caught")', G1: '=SUM(G1:G3)' });
  for (const cell of ['A1', 'B1', 'C1', 'D1', 'E1', 'G1']) assert.equal(at(engine, cell), '#REF!', cell);
  assert.equal(at(engine, 'F1'), 'caught');
  engine.apply(typed('C1', '5'));
  assert.deepEqual(['A1', 'B1', 'C1', 'D1', 'F1'].map((cell) => at(engine, cell)), [6, 6, 5, 6, 5], 'breaking the loop repairs it');
  // A loop that only shows while running, and long chains through INDIRECT.
  const hidden = engineOf({ A1: '=INDIRECT("A2")', A2: '=INDIRECT("A1")' });
  assert.equal(at(hidden, 'A1'), '#REF!');
  const chain: Record<string, string | number> = { A1: 1 };
  for (let i = 2; i <= 60; i += 1) chain[`A${i}`] = `=INDIRECT("A${i - 1}")+1`;
  const indirect = engineOf(chain);
  assert.equal(at(indirect, 'A60'), 60);
  indirect.apply(typed('A1', '101'));
  assert.equal(at(indirect, 'A60'), 160);
  const lookAhead = engineOf({ A1: '=SUM(A2:INDEX(C1:C9,1))', B5: '=A1' });
  assert.equal(at(lookAhead, 'B5'), '#REF!', 'the range A1:C2 includes the formula itself');
};

const spilling = (): void => {
  const engine = engineOf({ A1: '=SEQUENCE(3)', B1: '=SUM(A1:A5)', C1: '=A2*10', D3: 7 });
  assert.deepEqual(['A1', 'A2', 'A3', 'B1', 'C1'].map((cell) => at(engine, cell)), [1, 2, 3, 6, 20]);
  assert.deepEqual(engine.spillAt('s1', 2, 0), { row: 0, col: 0, range: { r1: 0, c1: 0, r2: 2, c2: 0 } });

  engine.apply(typed('A2', 'x'));
  assert.deepEqual(['A1', 'A2', 'A3', 'C1'].map((cell) => at(engine, cell)), ['#REF!', 'x', null, '#VALUE!']);
  assert.match((engine.value('s1', 0, 0) as CellError).message, /A2 already has something/);
  engine.apply(typed('A2', ''));
  assert.deepEqual(['A1', 'A2', 'A3', 'B1'].map((cell) => at(engine, cell)), [1, 2, 3, 6], 'clearing the way lets it spill again');

  engine.apply(typed('A1', '=SEQUENCE(5)'));
  assert.equal(at(engine, 'B1'), 15);
  engine.apply(typed('A1', '=SEQUENCE(2)'));
  assert.deepEqual([at(engine, 'A3'), at(engine, 'B1')], [null, 3], 'a shorter result cleans up after itself');
  engine.apply(typed('A1', ''));
  assert.deepEqual([at(engine, 'A2'), at(engine, 'B1')], [null, 0]);

  // Two arrays wanting the same cell: the one nearer the top left wins, whichever came first.
  const both = engineOf({ C2: '={1,2,3}' });
  both.apply(typed('D1', '={5;6;7}'));
  assert.deepEqual([at(both, 'D2'), at(both, 'C2')], [6, '#REF!']);
  both.apply(typed('D1', ''));
  assert.deepEqual([at(both, 'C2'), at(both, 'D2')], [1, 2]);

  // Arrays that feed arrays, with a total over all of them, are not a loop.
  const linked: Record<string, string> = { A1: '=SEQUENCE(1,2)', D1: '=SUM(B:B)' };
  for (let i = 2; i <= 80; i += 1) linked[`A${i}`] = `=ARRAYFORMULA({1,B${i - 1}*1})`;
  assert.equal(at(engineOf(linked), 'D1'), 160);

  assert.match((engineOf({ A999: '=SEQUENCE(5)' }).value('s1', 998, 0) as CellError).message, /Add 3 more rows/);
  assert.equal(at(engineOf({ A1: '=ARRAYFORMULA(A2:A4*2)', A2: 1 }), 'A1'), '#REF!', 'a result may not cover its own inputs');
  // The length of the result depends on cells it fills. It must settle, not hang.
  assert.equal(at(engineOf({ A1: '=SEQUENCE(D1)', D1: '=2+COUNT(A2:A9)' }), 'A1'), '#REF!');
};

const errorOrigins = (): void => {
  const engine = engineOf({ A1: '=1/A9', A2: '=A1+1', A3: '=SUM(A1:A2)', 'Data!B2': '=Sheet1!A3' });
  const value = engine.value('data', 1, 1) as CellError;
  const explained = explainError(value, { sheetId: 'data', row: 1, col: 1 });
  assert.equal(explained.cameFrom, 'A1', 'the error names the cell that caused it');
  assert.match(explained.cause, /empty cell/);
  assert.equal(explainError(value, { sheetId: 's1', row: 0, col: 0 }).cameFrom, null);
  assert.match((engine.evaluateFormula('=SUMM(1)', 's1', 0, 5) as CellError).message, /Did you mean SUM\?/);
};

const structure = (): void => {
  const engine = engineOf({ A1: 1, A2: 2, A3: 3, B1: '=SUM(A1:A3)', B2: '=$A$2*2', 'Data!A1': '=Sheet1!A3', 'Data!A2': '=total' });
  const names: Command = { type: 'setNames', names: [{ name: 'Total', sheetId: 's1', range: { r1: 0, c1: 1, r2: 0, c2: 1 } }] };
  engine.apply(names);
  assert.equal(at(engine, 'A2', 'data'), 6);
  const formula = (address: string, sheetId = 0): string | undefined => {
    const row = Number(address.slice(1)) - 1;
    return engine.workbook.sheets[sheetId].cells.get(cellKey(row, address.charCodeAt(0) - 65))?.f;
  };
  const original = copy(engine.workbook);

  const undoInsert = engine.apply({ type: 'insertRows', sheetId: 's1', at: 1, count: 2 });
  assert.deepEqual([formula('B1'), formula('B4'), formula('A1', 1)], ['=SUM(A1:A5)', '=$A$4*2', '=Sheet1!A5']);
  engine.apply(typed('A2', '10'));
  assert.equal(at(engine, 'A2', 'data'), 16, 'a row inserted inside a range is counted');
  engine.apply(typed('A2', ''));
  engine.apply(undoInsert);
  assert.deepEqual(engine.workbook, original);

  const undoDelete = engine.apply({ type: 'deleteRows', sheetId: 's1', at: 1, count: 1 });
  assert.deepEqual([at(engine, 'B1'), formula('B1')], [4, '=SUM(A1:A2)']);
  engine.apply(undoDelete);
  assert.deepEqual(engine.workbook, original);
  engine.apply({ type: 'deleteCols', sheetId: 's1', at: 1, count: 1 });
  assert.equal(at(engine, 'A2', 'data'), '#REF!', 'a deleted named range says so');

  const cut = engineOf({ A1: 4, A2: '=A1+C1', B1: '=A1*2', C1: 1, 'Data!A1': '=Sheet1!A1' });
  const before = copy(cut.workbook);
  const undoCut = cut.apply({ type: 'moveCells', sheetId: 's1', range: { r1: 0, c1: 0, r2: 1, c2: 0 }, toSheetId: 'data', row: 4, col: 2 });
  assert.deepEqual([at(cut, 'B1'), at(cut, 'C6', 'data'), at(cut, 'A1', 'data')], [8, 5, 4], 'references follow cut cells');
  cut.apply(undoCut);
  assert.deepEqual(cut.workbook, before);

  const sheets = engineOf({ A1: '=Data!A1', 'Data!A1': 3 });
  sheets.apply({ type: 'renameSheet', sheetId: 'data', name: 'Run 1' });
  assert.equal(sheets.workbook.sheets[0].cells.get(0)!.f, "='Run 1'!A1");
  assert.equal(at(sheets, 'A1'), 3);
  assert.throws(() => sheets.apply({ type: 'renameSheet', sheetId: 'data', name: 'sheet1' }), CommandError);
  const undoSheet = sheets.apply({ type: 'deleteSheet', sheetId: 'data' });
  assert.equal(at(sheets, 'A1'), '#REF!');
  sheets.apply(undoSheet);
  assert.equal(at(sheets, 'A1'), 3);
  const unchanged = copy(sheets.workbook);
  assert.throws(() => applyCommand(sheets.workbook, { type: 'batch', commands: [typed('A1', '9'), typed('ZZ1', '9')] }), CommandError);
  assert.deepEqual(sheets.workbook, unchanged, 'a batch that fails leaves nothing behind');
};

/** The block index must agree with a plain search. */
const dependencyIndex = (): void => {
  const rng = createRng(4);
  const index = new DependencyIndex<number>();
  const ranges = Array.from({ length: 200 }, () => {
    const r1 = rng.int(0, 60);
    const c1 = rng.int(0, 12);
    return { r1, c1, r2: rng.next() < 0.1 ? MAX_ROWS - 1 : r1 + rng.int(0, 30), c2: c1 + rng.int(0, 5) };
  });
  ranges.forEach((range, i) => index.add(range, i));
  for (let i = 0; i < 200; i += 3) index.remove(ranges[i], i);
  for (let row = 0; row < 95; row += 1) {
    for (let col = 0; col < 18; col += 1) {
      const found = new Set<number>();
      index.dependents(row, col, new Set(), (item) => found.add(item));
      const expected = ranges.flatMap((r, i) => (i % 3 && row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2 ? [i] : []));
      assert.deepEqual([...found].sort((a, b) => a - b), expected);
    }
  }
};

const ROWS = 14;
const COLS = 7;

const randomInput = (rng: ReturnType<typeof createRng>, sheets: string[]): string => {
  const cell = (): string => {
    const prefix = rng.next() < 0.2 ? `${sheets[rng.int(0, sheets.length - 1)]}!` : '';
    return `${prefix}${rng.next() < 0.2 ? '$' : ''}${'ABCDEFG'[rng.int(0, COLS - 1)]}${rng.next() < 0.2 ? '$' : ''}${rng.int(1, ROWS)}`;
  };
  const range = (): string => {
    const col = rng.int(0, COLS - 1);
    const row = rng.int(1, ROWS);
    return rng.next() < 0.1 ? `${'ABCDEFG'[col]}:${'ABCDEFG'[col]}` : `${'ABCDEFG'[col]}${row}:${'ABCDEFG'[Math.min(COLS - 1, col + rng.int(0, 1))]}${row + rng.int(0, 4)}`;
  };
  const formulas = [
    () => `=${cell()}+${cell()}`, () => `=SUM(${range()})`, () => `=IFERROR(${cell()}/${cell()},${cell()})`, () => `=COUNTA(${range()})&"x"`,
    () => `=SEQUENCE(${rng.int(1, 3)},${rng.int(1, 3)})`, () => `=ARRAYFORMULA(${range()}*2)`, () => `=INDIRECT("${cell()}")`, () => `=OFFSET(${cell()},1,0)`,
    () => `=SUMIF(${range()},">2",${range()})`, () => '=total*2', () => `=${cell()}`, () => `=TRANSPOSE(${range()})`,
  ];
  const kind = rng.next();
  if (kind < 0.25) return '';
  if (kind < 0.55) return String(rng.int(-5, 20));
  if (kind < 0.6) return 'text';
  return formulas[rng.int(0, formulas.length - 1)]();
};

const randomEdits = (seeds: number, steps: number): void => {
  for (let seed = 1; seed <= seeds; seed += 1) {
    const rng = createRng(seed);
    const workbook = createWorkbook();
    workbook.sheets.push(createSheet('s2', 'Data', 40, 20));
    workbook.sheets[0].rows = 40;
    workbook.sheets[0].cols = 20;
    workbook.names.push({ name: 'total', sheetId: 's1', range: { r1: 0, c1: 0, r2: 0, c2: 0 } });
    const engine = new Engine(workbook, FIXED);
    const original = copy(workbook);
    const undo: Command[] = [];
    const redo: Command[] = [];
    let nextId = 3;

    for (let step = 0; step < steps; step += 1) {
      const sheet = workbook.sheets[rng.int(0, workbook.sheets.length - 1)];
      const kind = rng.next();
      const edits = (count: number): CellChange[] =>
        Array.from({ length: count }, () => ({
          row: rng.int(0, ROWS - 1),
          col: rng.int(0, COLS - 1),
          cell: cellFromInput(randomInput(rng, workbook.sheets.map((s) => `'${s.name}'`))),
        }));
      const line = { at: rng.int(0, 10), count: rng.int(1, 3) };
      let command: Command = { type: 'setCells', sheetId: sheet.id, cells: edits(rng.int(1, 6)) };
      if (kind > 0.97) command = { type: 'renameSheet', sheetId: sheet.id, name: `Sheet ${nextId++}` };
      else if (kind > 0.95) command = { type: 'addSheet', sheet: createSheet(`s${nextId}`, `New${nextId++}`, 40, 20), index: rng.int(0, workbook.sheets.length) };
      else if (kind > 0.93 && workbook.sheets.length > 1) command = { type: 'deleteSheet', sheetId: sheet.id };
      else if (kind > 0.88) command = { type: 'insertRows', sheetId: sheet.id, ...line };
      else if (kind > 0.83 && sheet.rows > 25) command = { type: 'deleteRows', sheetId: sheet.id, ...line };
      else if (kind > 0.8) command = { type: 'insertCols', sheetId: sheet.id, at: rng.int(0, 5), count: 1 };
      else if (kind > 0.77 && sheet.cols > 15) command = { type: 'deleteCols', sheetId: sheet.id, at: rng.int(0, 5), count: 1 };
      else if (kind > 0.7) {
        const r1 = rng.int(0, 8);
        const c1 = rng.int(0, 4);
        command = {
          type: 'moveCells', sheetId: sheet.id, range: { r1, c1, r2: r1 + rng.int(0, 3), c2: c1 + rng.int(0, 1) },
          toSheetId: workbook.sheets[rng.int(0, workbook.sheets.length - 1)].id, row: rng.int(0, 9), col: rng.int(0, 5),
        };
      }
      undo.push(engine.apply(command));
      redo.push(command);
      assert.deepEqual(dump(engine), dump(new Engine(copy(workbook), FIXED)), `seed ${seed}, step ${step}: ${command.type}`);
    }

    const final = copy(workbook);
    const values = dump(engine);
    for (const command of [...undo].reverse()) engine.apply(command);
    assert.deepEqual(workbook, original, `seed ${seed}: undoing everything restores the workbook`);
    for (const command of redo) engine.apply(command);
    assert.deepEqual(workbook, final, `seed ${seed}: redo repeats the same changes`);
    assert.deepEqual(dump(engine), values, `seed ${seed}: with the same results`);
  }
};

/** 50,000 rows and 20,000 formulas. Limits are generous; the printed times are what to watch. */
const speed = (): string => {
  const timed = (run: () => void): number => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };
  /** The middle of five runs, each typing a different number. */
  const typical = (run: (i: number) => void): number => [2, 3, 4, 5, 6].map((i) => timed(() => run(i))).sort((a, b) => a - b)[2];

  const workbook = createWorkbook();
  const [sheet] = workbook.sheets;
  sheet.rows = 50_000;
  for (let row = 0; row < 50_000; row += 1) sheet.cells.set(cellKey(row, 0), { v: row * 0.01 });
  for (let row = 1; row <= 10_000; row += 1) {
    sheet.cells.set(cellKey(row, 1), { f: `=(A${row + 1}-A${row})/$H$1` });
    sheet.cells.set(cellKey(row, 2), { f: `=B${row + 1}*2+SUM(A${row}:A${row + 4})` });
  }
  sheet.cells.set(cellKey(0, 7), { v: 0.01 });
  sheet.cells.set(cellKey(1, 7), { f: '=AVERAGE(C:C)' });
  let engine!: Engine;
  const load = timed(() => { engine = new Engine(workbook, FIXED); });
  const edit = typical((i) => { engine.apply(typed('A5000', String(i))); });
  assert.ok(engine.lastRunCount < 15, `one reading reaches ${engine.lastRunCount} formulas`);
  const everything = typical((i) => { engine.apply(typed('H1', String(i))); });
  assert.equal(engine.lastRunCount, 20_001);
  const insert = timed(() => { engine.apply({ type: 'insertRows', sheetId: 's1', at: 10, count: 1 }); });

  // A chain 20,000 long must not overflow the stack, and nor must a running total.
  const long = createWorkbook();
  long.sheets[0].rows = 50_000;
  long.sheets[0].cells.set(0, { v: 1 });
  for (let row = 1; row < 20_000; row += 1) long.sheets[0].cells.set(cellKey(row, 0), { f: `=A${row}+1` });
  const chain = new Engine(long, FIXED);
  assert.equal(plain(chain.value('s1', 19_999, 0)), 20_000);
  const chainEdit = typical((i) => { chain.apply(typed('A1', String(i))); });
  assert.equal(plain(chain.value('s1', 19_999, 0)), 20_005);

  assert.ok(edit < 50, `an ordinary edit took ${edit.toFixed(1)} ms`);
  assert.ok(everything < 1000 && chainEdit < 1000 && load < 10_000, 'nothing is wildly slow');
  const ms = (value: number): string => `${value.toFixed(1)} ms`;
  return `20,000 formulas on 50,000 rows: load ${ms(load)}, edit one reading ${ms(edit)}, edit a constant they all use ${ms(everything)}, insert a row ${ms(insert)}; a 20,000-cell chain ${ms(chainEdit)}.`;
};

export const runEngineTests = (): string => {
  recalculation();
  cycles();
  spilling();
  errorOrigins();
  structure();
  dependencyIndex();
  randomEdits(100, 40);
  return speed();
};
