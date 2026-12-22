/**
 * Works out every formula in a workbook and keeps the results up to date.
 *
 * After an edit only the formulas that depend on it run again. They run in
 * dependency order, found with Tarjan's algorithm, which also finds circular
 * references: any group of formulas that depend on each other shows #REF!.
 */
import { cellKey, cellName, contains, intersects, keyCol, keyRow } from './address.ts';
import type { CellRange } from './address.ts';
import { applyCommand } from './commands.ts';
import type { Command } from './commands.ts';
import { nowSerial } from './dates.ts';
import { DependencyIndex } from './dependencyIndex.ts';
import { evaluate, guard, isMulti, toArray, toScalar } from './evaluate.ts';
import { functions } from './functions/index.ts';
import type { Ctx, Host } from './functions/registry.ts';
import { FormulaSyntaxError, parseFormula } from './parser.ts';
import type { AstNode, ParsedFormula } from './parser.ts';
import { refRange } from './rewrite.ts';
import { CIRCULAR_MESSAGE, CellError, array, errors, isArray, isError } from './values.ts';
import type { ArrayValue, RefValue, Scalar, Value } from './values.ts';
import { findSheet, hasContent } from './workbook.ts';
import type { Sheet, Workbook } from './workbook.ts';

interface Precedent {
  sheetId: string;
  range: CellRange;
}

interface FormulaCell {
  sheetId: string;
  row: number;
  col: number;
  text: string;
  parsed: ParsedFormula | CellError;
  precedents: Precedent[];
  volatile: boolean;
  dynamic: boolean;
  dirty: boolean;
  /** Cells filled by an array result, this one included. */
  spill: CellRange | null;
  /** Where the result would go if something were not in the way. */
  blocked: CellRange | null;
  /** Dirty cells found only while running (OFFSET, INDIRECT). */
  extra: Precedent[];
  /** Times run in this pass; stops loops that only appear through spilling. */
  runs: number;
  /** Found in a loop during this pass. It stays an error, or the loop would start again. */
  looped: boolean;
  /** Gave an array last time, so it is worth running before the cells that may read it. */
  spilled: boolean;
  /** Tarjan's algorithm. */
  index: number;
  low: number;
  onStack: boolean;
}

interface SheetState {
  /** Results by column, then row. */
  columns: Scalar[][];
  /** Goes up with every write to a column, so cached arrays know they are stale. */
  versions: number[];
  formulas: Map<number, FormulaCell>;
  spillOwners: Map<number, FormulaCell>;
  dependents: DependencyIndex<FormulaCell>;
  /** Dirty formulas by column, then row. */
  dirty: Map<number, Map<number, FormulaCell>>;
  dirtySpillers: Set<FormulaCell>;
}

/** Thrown when a formula reads a cell that is waiting to be worked out. */
class NotReady {
  readonly cell: Precedent;
  constructor(cell: Precedent) {
    this.cell = cell;
  }
}

/** Reruns allowed before a formula counts as part of a loop. */
const MAX_RUNS = 500;
const CACHED_ARRAYS = 64;
const MAX_PARSED = 100_000;

export interface EngineOptions {
  now?: () => number;
  random?: () => number;
}

export class Engine {
  readonly workbook: Workbook;
  /** Formulas run by the last recalculation, for tests and timing. */
  lastRunCount = 0;
  private readonly options: EngineOptions;
  private readonly host: Host;
  private states = new Map<string, SheetState>();
  private sheetIds = new Map<string, string>();
  private readonly parsed = new Map<string, ParsedFormula | CellError>();
  private dirtyCount = 0;
  private volatiles = new Set<FormulaCell>();
  private blockedCells = new Set<FormulaCell>();
  private usesHiddenRows = false;
  /**
   * Some formulas depend on each other only through the cells an array fills.
   * Which of them shows the error can depend on the order they run in, so while
   * this is true every edit recalculates everything, always in the same order.
   */
  private spillLoop = false;
  private deferred = 0;
  /** A result in this round made other cells dirty again, so the order worked out earlier may be stale. */
  private disturbed = false;
  private arrays = new Map<string, { stamp: number; value: ArrayValue }>();

  constructor(workbook: Workbook, options: EngineOptions = {}) {
    this.workbook = workbook;
    this.options = options;
    this.host = this.createHost();
    this.rebuild();
  }

  // --- Reading ---------------------------------------------------------------

  /** The value shown in a cell. */
  value(sheetId: string, row: number, col: number): Scalar {
    return this.states.get(sheetId)?.columns[col]?.[row] ?? null;
  }

  /** Visits the cells in a range that are not blank. */
  eachValue(sheetId: string, range: CellRange, visit: (value: Scalar, row: number, col: number) => void): void {
    this.host.eachCell({ kind: 'ref', sheetId, ...range }, visit);
  }

  /** One past the last row and column with something to show. */
  usedSize(sheetId: string): { rows: number; cols: number } {
    const { columns } = this.states.get(sheetId)!;
    let rows = 0;
    let cols = 0;
    columns.forEach((column, col) => {
      const last = column.findLastIndex((value) => value !== null);
      if (last < 0) return;
      cols = col + 1;
      rows = Math.max(rows, last + 1);
    });
    return { rows, cols };
  }

  /** The array result that fills this cell, or null. The first cell of `range` holds the formula. */
  spillAt(sheetId: string, row: number, col: number): { row: number; col: number; range: CellRange } | null {
    const owner = this.states.get(sheetId)?.spillOwners.get(cellKey(row, col));
    return owner?.spill ? { row: owner.row, col: owner.col, range: owner.spill } : null;
  }

  /** Works out a formula as if it were in a cell, without storing it. For previews and lesson checks. */
  evaluateFormula(text: string, sheetId: string, row: number, col: number): Scalar | ArrayValue {
    const parsed = this.parse(text);
    if (isError(parsed)) return this.withOrigin(parsed, sheetId, row, col);
    return this.run(parsed.ast, sheetId, row, col);
  }

  // --- Changing --------------------------------------------------------------

  /** Applies a command, recalculates, and returns the command that undoes it. */
  apply(command: Command): Command {
    const undo = applyCommand(this.workbook, command);
    const edits = this.cellEdits(command);
    const incremental = edits !== null && !this.spillLoop;
    if (incremental) this.editCells(edits);
    if (!incremental || this.spillLoop) this.rebuild();
    return undo;
  }

  /** Runs RAND, NOW and the like again, as pressing F5 does. */
  recalculate(): void {
    if (this.spillLoop) {
      this.rebuild();
      return;
    }
    this.lastRunCount = 0;
    this.finishPass();
  }

  /** Forgets every result and works them all out again. */
  rebuild(): void {
    this.states = new Map();
    this.sheetIds = new Map();
    this.volatiles = new Set();
    this.blockedCells = new Set();
    this.spillLoop = false;
    this.usesHiddenRows = false;
    this.arrays = new Map();
    this.dirtyCount = 0;
    this.lastRunCount = 0;
    for (const sheet of this.workbook.sheets) {
      this.sheetIds.set(sheet.name.toLowerCase(), sheet.id);
      this.states.set(sheet.id, {
        columns: [],
        versions: [],
        formulas: new Map(),
        spillOwners: new Map(),
        dependents: new DependencyIndex(),
        dirty: new Map(),
        dirtySpillers: new Set(),
      });
    }
    for (const sheet of this.workbook.sheets) {
      const formulas: number[] = [];
      for (const [key, cell] of sheet.cells) {
        if (cell.f !== undefined) formulas.push(key);
        else if (cell.v !== undefined) this.write(sheet.id, keyRow(key), keyCol(key), cell.v);
      }
      formulas.sort((a, b) => a - b);
      for (const key of formulas) this.addFormula(sheet.id, keyRow(key), keyCol(key), sheet.cells.get(key)!.f!);
    }
    for (const state of this.states.values()) for (const cell of state.formulas.values()) this.setDirty(cell);
    this.finishPass();
  }

  /** The cells a command edits, or null when it changes the shape of the workbook. */
  private cellEdits(command: Command): Map<string, Set<number>> | null {
    const edits = new Map<string, Set<number>>();
    const visit = (part: Command): boolean => {
      if (part.type === 'batch') return part.commands.every(visit);
      if (part.type === 'setTitle' || part.type === 'reorderSheet' || part.type === 'setFrozen' || part.type === 'setSheetColor' || part.type === 'setFeatures') return true;
      // Only SUBTOTAL looks at hidden rows; a new size changes no value.
      if (part.type === 'setLines') return !this.usesHiddenRows || part.axis === 'col';
      if (part.type !== 'setCells') return false;
      let keys = edits.get(part.sheetId);
      if (!keys) edits.set(part.sheetId, (keys = new Set()));
      for (const { row, col } of part.cells) keys.add(cellKey(row, col));
      return true;
    };
    return visit(command) ? edits : null;
  }

  private editCells(edits: Map<string, Set<number>>): void {
    this.lastRunCount = 0;
    const changed: Precedent[] = [];
    for (const [sheetId, keys] of edits) {
      const sheet = findSheet(this.workbook, sheetId);
      const state = this.states.get(sheetId)!;
      for (const key of keys) {
        const row = keyRow(key);
        const col = keyCol(key);
        const cell = sheet.cells.get(key);
        const old = state.formulas.get(key);
        if (old && old.text === cell?.f) continue;
        const spiller = old ? undefined : state.spillOwners.get(key);
        if (!old && cell?.f === undefined && !spiller && (cell?.v ?? null) === this.value(sheetId, row, col)) continue;

        if (old) this.removeFormula(old);
        if (cell?.f !== undefined) {
          this.write(sheetId, row, col, null);
          this.setDirty(this.addFormula(sheetId, row, col, cell.f));
        } else if (cell?.v !== undefined || !spiller) {
          this.write(sheetId, row, col, cell?.v ?? null);
        }
        if (spiller) this.markDirty([this.cellOf(spiller)], [spiller]);
        this.wakeBlocked(sheetId, { r1: row, c1: col, r2: row, c2: col });
        changed.push({ sheetId, range: { r1: row, c1: col, r2: row, c2: col } });
      }
    }
    this.markDirty(changed);
    this.finishPass();
  }

  // --- Formulas and their dependencies ----------------------------------------

  private parse(text: string): ParsedFormula | CellError {
    let result = this.parsed.get(text);
    if (!result) {
      try {
        result = parseFormula(text);
      } catch (error) {
        if (!(error instanceof FormulaSyntaxError)) throw error;
        result = errors.parse(error.message);
      }
      if (this.parsed.size >= MAX_PARSED) this.parsed.clear();
      this.parsed.set(text, result);
    }
    return result;
  }

  private addFormula(sheetId: string, row: number, col: number, text: string): FormulaCell {
    const parsed = this.parse(text);
    const cell: FormulaCell = {
      sheetId, row, col, text, parsed,
      precedents: [], volatile: false, dynamic: false, dirty: false, spill: null, blocked: null,
      extra: [], runs: 0, looped: false, spilled: false, index: 0, low: 0, onStack: false,
    };
    if (!isError(parsed)) {
      this.analyse(cell, parsed);
      for (const { sheetId: id, range } of cell.precedents) this.states.get(id)!.dependents.add(range, cell);
    }
    this.states.get(sheetId)!.formulas.set(cellKey(row, col), cell);
    if (cell.volatile || cell.dynamic) this.volatiles.add(cell);
    return cell;
  }

  private analyse(cell: FormulaCell, parsed: ParsedFormula): void {
    for (const ref of parsed.refs) {
      const sheetId = ref.sheet === undefined ? cell.sheetId : this.sheetIds.get(ref.sheet.toLowerCase());
      if (sheetId !== undefined) cell.precedents.push({ sheetId, range: refRange(ref) });
    }
    for (const name of parsed.names) {
      const named = this.workbook.names.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
      if (named?.range && this.states.has(named.sheetId)) cell.precedents.push({ sheetId: named.sheetId, range: named.range });
    }
    for (const call of parsed.calls) {
      if (call === 'SUBTOTAL') this.usesHiddenRows = true;
      const def = functions.get(call);
      if (def?.volatile) cell.volatile = true;
      if (def?.dynamic) cell.dynamic = true;
    }
    if (readsBeyondItsText(parsed.ast)) cell.dynamic = true;
  }

  private removeFormula(cell: FormulaCell): void {
    const state = this.states.get(cell.sheetId)!;
    for (const { sheetId, range } of cell.precedents) this.states.get(sheetId)!.dependents.remove(range, cell);
    this.clearDirty(cell);
    this.retract(cell, null);
    this.volatiles.delete(cell);
    this.blockedCells.delete(cell);
    state.formulas.delete(cellKey(cell.row, cell.col));
  }

  // --- Marking what needs to run ----------------------------------------------

  private cellOf(cell: FormulaCell): Precedent {
    return { sheetId: cell.sheetId, range: cell.spill ?? { r1: cell.row, c1: cell.col, r2: cell.row, c2: cell.col } };
  }

  private setDirty(cell: FormulaCell): void {
    if (cell.dirty) return;
    this.disturbed = true;
    cell.dirty = true;
    cell.index = 0;
    cell.onStack = false;
    const state = this.states.get(cell.sheetId)!;
    let column = state.dirty.get(cell.col);
    if (!column) state.dirty.set(cell.col, (column = new Map()));
    column.set(cell.row, cell);
    if (cell.spill) state.dirtySpillers.add(cell);
    this.dirtyCount += 1;
  }

  private clearDirty(cell: FormulaCell): void {
    if (!cell.dirty) return;
    cell.dirty = false;
    const state = this.states.get(cell.sheetId)!;
    const column = state.dirty.get(cell.col)!;
    column.delete(cell.row);
    if (!column.size) state.dirty.delete(cell.col);
    state.dirtySpillers.delete(cell);
    this.dirtyCount -= 1;
  }

  /** Marks everything that depends on `areas`, near or far. A dirty cell's dependents are already dirty. */
  private markDirty(areas: Precedent[], also: FormulaCell[] = []): void {
    const seen = new Map<string, Set<number>>();
    const queue = [...areas];
    const visit = (cell: FormulaCell): void => {
      if (cell.dirty) return;
      this.setDirty(cell);
      queue.push(this.cellOf(cell));
    };
    also.forEach(visit);
    for (let area = queue.pop(); area; area = queue.pop()) {
      const { sheetId, range } = area;
      let blocks = seen.get(sheetId);
      if (!blocks) seen.set(sheetId, (blocks = new Set()));
      const { dependents } = this.states.get(sheetId)!;
      for (let row = range.r1; row <= range.r2; row += 1) {
        for (let col = range.c1; col <= range.c2; col += 1) dependents.dependents(row, col, blocks, visit);
      }
    }
  }

  /** Something in the way of a blocked array has changed: let it try again, or name the right cell. */
  private wakeBlocked(sheetId: string, area: CellRange): void {
    for (const cell of this.blockedCells) {
      if (cell.sheetId === sheetId && intersects(cell.blocked!, area)) this.markDirty([], [cell]);
    }
  }

  // --- Running ----------------------------------------------------------------

  private finishPass(): void {
    const ran = new Set<FormulaCell>();
    this.markDirty([], [...this.volatiles]);
    // Take back the arrays that are about to change. A partial recalculation
    // then starts from the same position as a full one and ends the same way.
    for (const state of this.states.values()) {
      for (const cell of state.dirtySpillers) {
        cell.spilled = true;
        this.retract(cell, null);
      }
    }
    while (this.dirtyCount > 0) {
      const first: FormulaCell[] = [];
      const rest: FormulaCell[] = [];
      for (const state of this.states.values()) {
        for (const column of state.dirty.values()) for (const cell of column.values()) (cell.spilled ? first : rest).push(cell);
      }
      const waiting = first.concat(rest);
      this.deferred = 0;
      this.disturbed = false;
      this.runInOrder(waiting, ran);
    }
    for (const cell of ran) {
      cell.runs = 0;
      cell.looped = false;
      cell.spilled = false;
      cell.extra = [];
    }
  }

  /** The dirty formulas that decide what is shown in `range`. */
  private dirtyIn(sheetId: string, range: CellRange, found: FormulaCell[] = []): FormulaCell[] {
    const state = this.states.get(sheetId)!;
    if (range.r1 === range.r2 && range.c1 === range.c2) {
      const direct = state.dirty.get(range.c1)?.get(range.r1);
      if (direct) found.push(direct);
      const owner = state.dirtySpillers.size ? state.spillOwners.get(cellKey(range.r1, range.c1)) : undefined;
      if (owner?.dirty && owner !== direct) found.push(owner);
      return found;
    }
    for (const [col, column] of state.dirty) {
      if (col < range.c1 || col > range.c2) continue;
      if (column.size <= range.r2 - range.r1) {
        for (const [row, other] of column) if (row >= range.r1 && row <= range.r2) found.push(other);
      } else {
        for (let row = range.r1; row <= range.r2; row += 1) {
          const other = column.get(row);
          if (other) found.push(other);
        }
      }
    }
    for (const spiller of state.dirtySpillers) if (intersects(spiller.spill!, range)) found.push(spiller);
    return found;
  }

  /** The dirty formulas whose results `cell` reads. */
  private dirtyPrecedents(cell: FormulaCell): FormulaCell[] {
    const found: FormulaCell[] = [];
    for (const { sheetId, range } of cell.precedents) this.dirtyIn(sheetId, range, found);
    for (const { sheetId, range } of cell.extra) this.dirtyIn(sheetId, range, found);
    return found;
  }

  /** Tarjan's algorithm with its own stack: a chain of 20,000 cells must not overflow the call stack. */
  private runInOrder(cells: FormulaCell[], ran: Set<FormulaCell>): void {
    let counter = 0;
    const stack: FormulaCell[] = [];
    const active: { cell: FormulaCell; needs: FormulaCell[]; next: number; loop: boolean }[] = [];
    for (const cell of cells) cell.index = 0;
    const enter = (cell: FormulaCell): void => {
      counter += 1;
      cell.index = counter;
      cell.low = counter;
      cell.onStack = true;
      stack.push(cell);
      const needs = this.dirtyPrecedents(cell);
      active.push({ cell, needs, next: 0, loop: needs.includes(cell) });
    };

    for (const root of cells) {
      if (!root.dirty || root.index) continue;
      enter(root);
      while (active.length) {
        const frame = active[active.length - 1];
        const { cell } = frame;
        if (frame.next < frame.needs.length) {
          const need = frame.needs[frame.next];
          frame.next += 1;
          if (!need.dirty) continue;
          if (!need.index) enter(need);
          else if (need.onStack) cell.low = Math.min(cell.low, need.index);
          continue;
        }
        active.pop();
        if (active.length) {
          const parent = active[active.length - 1].cell;
          parent.low = Math.min(parent.low, cell.low);
        }
        if (cell.low !== cell.index) continue;
        const group: FormulaCell[] = [];
        let member: FormulaCell;
        do {
          member = stack.pop()!;
          member.onStack = false;
          group.push(member);
        } while (member !== cell);
        const loops = group.length > 1 || frame.loop;
        if (loops && group.some((each) => each.spill)) this.spillLoop = true;
        for (const each of group) {
          ran.add(each);
          if (loops) each.looped = true;
          if (each.looped) this.finish(each, this.circular(each));
          else this.runCell(each);
        }
      }
    }
  }

  private circular(cell: FormulaCell): CellError {
    return new CellError('#REF!', CIRCULAR_MESSAGE, { sheetId: cell.sheetId, row: cell.row, col: cell.col });
  }

  private runCell(cell: FormulaCell): void {
    // Something it reads has to run again first. It stays dirty for the next round.
    if ((this.disturbed || this.deferred > 0) && this.dirtyPrecedents(cell).length) return;
    this.lastRunCount += 1;
    cell.runs += 1;
    if (cell.runs > MAX_RUNS) {
      cell.looped = true;
      this.spillLoop = true;
      this.finish(cell, this.circular(cell));
      return;
    }
    if (isError(cell.parsed)) {
      this.finish(cell, this.withOrigin(cell.parsed, cell.sheetId, cell.row, cell.col));
      return;
    }
    let result: Scalar | ArrayValue;
    this.checking = cell.dynamic || this.deferred > 0;
    try {
      result = this.run(cell.parsed.ast, cell.sheetId, cell.row, cell.col);
    } catch (error) {
      if (!(error instanceof NotReady)) throw error;
      // Leave it dirty. The next round knows about this dependency.
      cell.extra.push(error.cell);
      cell.runs -= 1;
      this.deferred += 1;
      return;
    } finally {
      this.checking = false;
    }
    this.finish(cell, result);
  }

  /** True while the running formula might read a cell that is still dirty. */
  private checking = false;

  private withOrigin(error: CellError, sheetId: string, row: number, col: number): CellError {
    return error.origin ? error : new CellError(error.code, error.message, { sheetId, row, col });
  }

  private run(ast: AstNode, sheetId: string, row: number, col: number): Scalar | ArrayValue {
    const ctx: Ctx = { host: this.host, sheetId, row, col, array: false, env: null, depth: 0, evaluate };
    const result = guard((): Value => {
      const value = evaluate(ast, ctx);
      if (!isMulti(value)) return toScalar(ctx, value);
      const values = toArray(ctx, value);
      if (!values.data.length) throw errors.na('This result is empty.');
      return values.data.length === 1 ? values.data[0] : values;
    }) as Scalar | ArrayValue;
    if (isError(result)) return this.withOrigin(result, sheetId, row, col);
    if (isArray(result) && result.data.some((value) => isError(value) && !value.origin)) {
      return array(result.rows, result.cols, result.data.map((value) => (isError(value) ? this.withOrigin(value, sheetId, row, col) : value)));
    }
    return result;
  }

  // --- Storing results ---------------------------------------------------------

  private write(sheetId: string, row: number, col: number, value: Scalar): void {
    const state = this.states.get(sheetId)!;
    while (state.columns.length <= col) {
      state.columns.push([]);
      state.versions.push(0);
    }
    const column = state.columns[col];
    if (row >= column.length) {
      if (value === null) return;
      while (column.length < row) column.push(null);
      column.push(value);
    } else column[row] = value;
    state.versions[col] += 1;
  }

  private finish(cell: FormulaCell, result: Scalar | ArrayValue): void {
    this.clearDirty(cell);
    this.blockedCells.delete(cell);
    cell.blocked = null;
    const { sheetId, row, col } = cell;
    let value = result;
    let target: CellRange | null = null;
    if (isArray(result)) {
      const wanted = { r1: row, c1: col, r2: row + result.rows - 1, c2: col + result.cols - 1 };
      const problem = this.findRoom(cell, wanted);
      if (problem) value = this.withOrigin(problem, sheetId, row, col);
      else target = wanted;
    }
    this.retract(cell, target);
    if (!target || !isArray(value)) {
      this.write(sheetId, row, col, value as Scalar);
      return;
    }
    const state = this.states.get(sheetId)!;
    const old = cell.spill;
    const added: Precedent[] = [];
    for (let r = 0; r < value.rows; r += 1) {
      for (let c = 0; c < value.cols; c += 1) {
        this.write(sheetId, row + r, col + c, value.data[r * value.cols + c]);
        state.spillOwners.set(cellKey(row + r, col + c), cell);
        if (!(old && contains(old, row + r, col + c)) && (r || c)) {
          added.push({ sheetId, range: { r1: row + r, c1: col + c, r2: row + r, c2: col + c } });
        }
      }
    }
    cell.spill = target;
    // Formulas that already read these cells while they were empty must run again.
    if (added.length) {
      this.wakeBlocked(sheetId, target);
      this.markDirty(added, [...this.volatiles].filter((other) => other.dynamic && other !== cell && !other.dirty && other.runs > 0));
    }
  }

  /** Checks that an array result fits. Between two arrays, the one nearer the top left wins. */
  private findRoom(cell: FormulaCell, wanted: CellRange): CellError | null {
    const sheet: Sheet = findSheet(this.workbook, cell.sheetId);
    const state = this.states.get(cell.sheetId)!;
    if (wanted.r2 >= sheet.rows || wanted.c2 >= sheet.cols) {
      const [count, what] = wanted.r2 >= sheet.rows ? [wanted.r2 - sheet.rows + 1, 'rows'] : [wanted.c2 - sheet.cols + 1, 'columns'];
      return errors.ref(`This result needs more space than the sheet has. Add ${count} more ${what}.`);
    }
    for (const { sheetId, range } of cell.precedents) {
      if (sheetId === cell.sheetId && intersects(range, wanted)) {
        return errors.ref('Circular dependency: this result would fill cells that the formula itself reads.');
      }
    }
    const evicted = new Set<FormulaCell>();
    for (let row = wanted.r1; row <= wanted.r2; row += 1) {
      for (let col = wanted.c1; col <= wanted.c2; col += 1) {
        if (row === cell.row && col === cell.col) continue;
        const key = cellKey(row, col);
        const owner = state.spillOwners.get(key);
        const loses = owner && owner !== cell && (owner.row < cell.row || (owner.row === cell.row && owner.col < cell.col));
        if (hasContent(sheet.cells.get(key)) || loses) {
          cell.blocked = wanted;
          this.blockedCells.add(cell);
          return errors.ref(`The result needs several cells, but ${cellName(row, col)} already has something in it. Clear that cell to make room.`);
        }
        if (owner && owner !== cell) evicted.add(owner);
      }
    }
    for (const other of evicted) {
      this.markDirty([], [other]);
      this.retract(other, null);
    }
    return null;
  }

  /** Gives back spilled cells outside `keep`. */
  private retract(cell: FormulaCell, keep: CellRange | null): void {
    const old = cell.spill;
    if (!old) return;
    const state = this.states.get(cell.sheetId)!;
    const sheet = findSheet(this.workbook, cell.sheetId);
    const freed: Precedent[] = [];
    for (let row = old.r1; row <= old.r2; row += 1) {
      for (let col = old.c1; col <= old.c2; col += 1) {
        if (keep && contains(keep, row, col)) continue;
        const key = cellKey(row, col);
        if (state.spillOwners.get(key) === cell) state.spillOwners.delete(key);
        if (row === cell.row && col === cell.col) continue;
        if (!hasContent(sheet.cells.get(key))) this.write(cell.sheetId, row, col, null);
        freed.push({ sheetId: cell.sheetId, range: { r1: row, c1: col, r2: row, c2: col } });
      }
    }
    if (!keep) {
      cell.spill = null;
      state.dirtySpillers.delete(cell);
    }
    if (freed.length) {
      this.markDirty(freed);
      this.wakeBlocked(cell.sheetId, old);
    }
  }

  // --- What formulas can ask -----------------------------------------------------

  private checkReady(sheetId: string, range: CellRange): void {
    if (!this.checking) return;
    if (this.dirtyIn(sheetId, range).length) throw new NotReady({ sheetId, range });
  }

  private createHost(): Host {
    const readArray = (ref: RefValue): ArrayValue => {
      this.checkReady(ref.sheetId, ref);
      const state = this.states.get(ref.sheetId)!;
      let stamp = 0;
      for (let col = ref.c1; col <= ref.c2; col += 1) stamp += state.versions[col] ?? 0;
      const key = `${ref.sheetId}:${ref.r1}:${ref.c1}:${ref.r2}:${ref.c2}`;
      const cached = this.arrays.get(key);
      if (cached?.stamp === stamp) return cached.value;
      const rows = ref.r2 - ref.r1 + 1;
      const cols = ref.c2 - ref.c1 + 1;
      const data = new Array<Scalar>(rows * cols).fill(null);
      for (let c = 0; c < cols; c += 1) {
        const column = state.columns[ref.c1 + c];
        const end = Math.min(rows, (column?.length ?? 0) - ref.r1);
        for (let r = 0; r < end; r += 1) data[r * cols + c] = column[ref.r1 + r];
      }
      const value = array(rows, cols, data);
      this.arrays.delete(key);
      if (this.arrays.size >= CACHED_ARRAYS) this.arrays.delete(this.arrays.keys().next().value!);
      this.arrays.set(key, { stamp, value });
      return value;
    };
    return {
      readArray,
      read: (sheetId, row, col) => {
        this.checkReady(sheetId, { r1: row, c1: col, r2: row, c2: col });
        return this.value(sheetId, row, col);
      },
      eachCell: (ref, visit) => {
        this.checkReady(ref.sheetId, ref);
        const { columns } = this.states.get(ref.sheetId)!;
        for (let col = ref.c1; col <= Math.min(ref.c2, columns.length - 1); col += 1) {
          const column = columns[col];
          const end = Math.min(ref.r2, column.length - 1);
          for (let row = ref.r1; row <= end; row += 1) if (column[row] !== null) visit(column[row], row, col);
        }
      },
      sheetId: (name) => this.sheetIds.get(name.toLowerCase()) ?? null,
      sheetSize: (sheetId) => findSheet(this.workbook, sheetId),
      namedRange: (name) => {
        const named = this.workbook.names.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
        if (!named) return null;
        if (!named.range) throw errors.ref(`The cells named "${named.name}" have been deleted.`);
        return { kind: 'ref', sheetId: named.sheetId, ...named.range };
      },
      formulaAt: (sheetId, row, col) => findSheet(this.workbook, sheetId).cells.get(cellKey(row, col))?.f ?? null,
      isRowHidden: (sheetId, row, byFilterOnly) => {
        const info = findSheet(this.workbook, sheetId).rowInfo.get(row);
        return info !== undefined && (info.filtered === true || (!byFilterOnly && info.hidden === true));
      },
      now: this.options.now ?? (() => nowSerial()),
      random: this.options.random ?? Math.random,
    };
  }
}

/**
 * True when a formula can read cells its references do not mention: A1:INDEX(…)
 * spans everything between, and SUMIF stretches a short third range.
 */
const readsBeyondItsText = (node: AstNode): boolean => {
  switch (node.type) {
    case 'range':
      return true;
    case 'unary':
      return readsBeyondItsText(node.arg);
    case 'binary':
      return readsBeyondItsText(node.left) || readsBeyondItsText(node.right);
    case 'array':
      return node.rows.some((row) => row.some(readsBeyondItsText));
    case 'apply':
      return readsBeyondItsText(node.target) || node.args.some(readsBeyondItsText);
    case 'call': {
      if ((node.name === 'SUMIF' || node.name === 'AVERAGEIF') && node.args.length === 3) {
        const [tested, , target] = node.args;
        if (tested.type !== 'ref' || target.type !== 'ref') return true;
        const a = refRange(tested);
        const b = refRange(target);
        if (a.r2 - a.r1 !== b.r2 - b.r1 || a.c2 - a.c1 !== b.c2 - b.c1) return true;
      }
      return node.args.some(readsBeyondItsText);
    }
    default:
      return false;
  }
};
