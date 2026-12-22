/**
 * One open workbook: what is selected, what is being typed, undo and redo. It
 * has no DOM code. The interface calls these methods and redraws when told to.
 */
import { cellKey, cellName, colName, contains, intersects } from './address.ts';
import type { CellPos, CellRange } from './address.ts';
import { clipHtml, copyCells, placePasted, valueCell } from './clipboard.ts';
import type { Clip, PastedCell } from './clipboard.ts';
import { CommandError } from './commands.ts';
import type { CellChange, Command } from './commands.ts';
import { nowSerial } from './dates.ts';
import { displayText, inferFormat } from './display.ts';
import { Engine } from './engine.ts';
import { autoFillEnd, fillCells } from './fill.ts';
import { applySuggestion, canInsertRef, closeBrackets, cycleAbsolute, isFormula, suggestAt } from './formulaAssist.ts';
import type { Suggestions } from './formulaAssist.ts';
import { colLayout, roughMeasure, rowLayout } from './layout.ts';
import type { Measure } from './layout.ts';
import { expandRange, isCovered, mergeAt, mergeStart } from './merges.ts';
import { ConditionalStyles } from './conditionalFormat.ts';
import { patchStyle } from './styles.ts';
import { inputProblem } from './validation.ts';
import { FormulaSyntaxError, parseFormula } from './parser.ts';
import { normalizeFormula, refRange, refText, shiftFormula } from './rewrite.ts';
import type { Axis } from './rewrite.ts';
import {
  addRange, clampSelection, cycleWithin, extendTo, isFullCols, isFullRows, jumpFrom, lastRange, selectCell, selectRange, span, stepFrom,
} from './selection.ts';
import type { Direction, GridShape, Selection } from './selection.ts';
import { isError } from './values.ts';
import { MAX_SHEET_COLS, MAX_SHEET_ROWS, cellFromInput, copySheet, createSheet, createWorkbook, editText, findSheet, hasContent, withoutContent, PLAIN_TEXT } from './workbook.ts';
import type { Cell, CellStyle, LineInfo, Sheet, Workbook } from './workbook.ts';

/** What lessons can listen to. */
export type SessionEvent =
  | { type: 'select'; sheetId: string; selection: Selection }
  | { type: 'edit'; sheetId: string; row: number; col: number; text: string }
  | { type: 'command'; name: string; command: Command }
  | { type: 'shortcut'; id: string }
  | { type: 'menu'; id: string };

export interface EditState {
  sheetId: string;
  row: number;
  col: number;
  original: string;
  text: string;
  /** Text selection, shared by the cell and the formula bar. */
  start: number;
  end: number;
  /** In 'enter' the arrow keys leave the cell; in 'edit' they move the caret. */
  mode: 'enter' | 'edit';
  source: 'cell' | 'bar';
  /** The reference being chosen by clicking, dragging or with the arrow keys. */
  point: { start: number; end: number; sheetId: string; anchor: CellPos; focus: CellPos } | null;
  suggestions: Suggestions | null;
  suggestionIndex: number;
}

interface HistoryEntry {
  name: string;
  command: Command;
  undo: Command;
  before: { sheetId: string; selection: Selection };
  after: { sheetId: string; selection: Selection };
}

export type PasteMode = 'all' | 'values' | 'format' | 'transpose';

export interface SelectionStats {
  /** Cells that are not empty. */
  count: number;
  /** Cells that hold a number. */
  numbers: number;
  sum: number;
  average: number;
  min: number;
  max: number;
}

const MAX_HISTORY = 200;
const ORIGIN: CellPos = { row: 0, col: 0 };
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,249}$/;

export class Session {
  readonly engine: Engine;
  activeSheetId: string;
  edit: EditState | null = null;
  clip: Clip | null = null;
  /** A problem to show the person, cleared by the next action. */
  message: string | null = null;
  /** Goes up whenever anything visible changes. */
  version = 0;
  /** Goes up whenever the workbook changes, undo and redo included. */
  changes = 0;
  /** How the workbook is being looked at; not part of it. */
  view: { zoom: number; formulas: boolean; formulaBar: boolean; found: ReadonlySet<number> | null } = { zoom: 1, formulas: false, formulaBar: true, found: null };
  /** Styles picked up by the paint roller, by row and column. `keep` paints more than once. */
  roller: { styles: (CellStyle | undefined)[][]; keep: boolean } | null = null;
  /** The chart that is selected, on the active sheet. */
  chartId: string | null = null;
  /** Set by a lesson while it changes locked cells itself. */
  ignoreLocks = false;
  private measure: Measure = roughMeasure;
  private conditional: ConditionalStyles | null = null;
  private readonly selections = new Map<string, Selection>();
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  /** Collects the steps of a `transact`. */
  private recording: HistoryEntry[] | null = null;
  private readonly watchers = new Set<() => void>();
  private readonly listeners = new Set<(event: SessionEvent) => void>();
  private shapes = new Map<string, GridShape>();
  /** Where a run of Tabs began, so Enter can go back under it. */
  private tabStart: number | null = null;
  private clipCount = 0;

  constructor(workbook: Workbook = createWorkbook()) {
    this.engine = new Engine(workbook);
    this.activeSheetId = workbook.sheets[0].id;
  }

  // --- Watching -----------------------------------------------------------------

  readonly subscribe = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => this.watchers.delete(watcher);
  };

  on(listener: (event: SessionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: SessionEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private changed(): void {
    this.version += 1;
    for (const watcher of this.watchers) watcher();
  }

  say(message: string | null): void {
    if (this.message === message) return;
    this.message = message;
    this.changed();
  }

  setView(changes: Partial<Session['view']>): void {
    this.view = { ...this.view, ...changes };
    this.changed();
  }

  selectChart(id: string | null): void {
    if (this.chartId === id) return;
    this.chartId = id;
    this.changed();
  }

  setRoller(roller: Session['roller']): void {
    this.roller = roller;
    this.changed();
  }

  /** Lets row heights follow the fonts that are really used. */
  setMeasure(measure: Measure): void {
    this.measure = measure;
    this.shapes.clear();
    this.changed();
  }

  // --- Reading -------------------------------------------------------------------

  get workbook(): Workbook {
    return this.engine.workbook;
  }

  get sheet(): Sheet {
    return findSheet(this.workbook, this.activeSheetId);
  }

  get selection(): Selection {
    return this.selections.get(this.activeSheetId) ?? selectCell(ORIGIN);
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get shape(): GridShape {
    const { sheet } = this;
    let shape = this.shapes.get(sheet.id);
    if (!shape) {
      const cols = colLayout(sheet);
      shape = {
        rows: rowLayout(this.engine, sheet, cols, this.measure),
        cols,
        isCovered: (row, col) => isCovered(sheet.merges, row, col),
        isFilled: (row, col) => this.engine.value(sheet.id, row, col) !== null,
      };
      this.shapes.set(sheet.id, shape);
    }
    return shape;
  }

  /** A cell, or the whole merge it belongs to. */
  cellRange({ row, col }: CellPos): CellRange {
    return mergeAt(this.sheet.merges, row, col) ?? { r1: row, c1: col, r2: row, c2: col };
  }

  /** Whether more than one cell is selected; a merge counts as one. */
  get hasMany(): boolean {
    const { ranges, active } = this.selection;
    const one = this.cellRange(active);
    const [range] = ranges;
    return ranges.length > 1 || range.r1 !== one.r1 || range.c1 !== one.c1 || range.r2 !== one.r2 || range.c2 !== one.c2;
  }

  /** What conditional formats and alternating colours add to a cell on the active sheet. */
  conditionalStyle(row: number, col: number): Partial<CellStyle> | null {
    const { sheet } = this;
    if (!sheet.formats.length && !sheet.banding.length) return null;
    this.conditional ??= new ConditionalStyles(this.engine, sheet.id);
    return this.conditional.at(row, col);
  }

  /** What the editor and the formula bar show for a cell that is not being edited. */
  textAt(row: number, col: number): string {
    return editText(this.sheet.cells.get(cellKey(row, col)));
  }

  shownAt(row: number, col: number): string {
    return displayText(this.engine.value(this.activeSheetId, row, col), this.sheet.cells.get(cellKey(row, col))?.style?.numberFormat);
  }

  stats(): SelectionStats | null {
    const { ranges } = this.selection;
    if (!this.hasMany) return null;
    let count = 0;
    let numbers = 0;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    ranges.forEach((range, i) => {
      this.engine.eachValue(this.activeSheetId, range, (value, row, col) => {
        // A total leaves out the rows a filter hides.
        if (this.sheet.rowInfo.get(row)?.filtered) return;
        if (ranges.slice(0, i).some((earlier) => contains(earlier, row, col))) return;
        count += 1;
        if (typeof value !== 'number') return;
        numbers += 1;
        sum += value;
        min = Math.min(min, value);
        max = Math.max(max, value);
      });
    });
    return count ? { count, numbers, sum: Number(sum.toPrecision(15)), average: sum / numbers, min, max } : null;
  }

  /** The value of a formula while it is typed, or null when it is not ready. */
  preview(): string | null {
    const { edit } = this;
    if (!edit || !isFormula(edit.text)) return null;
    const text = closeBrackets(edit.text);
    try {
      parseFormula(text);
    } catch (error) {
      if (error instanceof FormulaSyntaxError) return null;
      throw error;
    }
    const result = this.engine.evaluateFormula(text, edit.sheetId, edit.row, edit.col);
    const home = findSheet(this.workbook, edit.sheetId);
    const format = home.cells.get(cellKey(edit.row, edit.col))?.style?.numberFormat ?? inferFormat(this.workbook, home, text);
    if (typeof result === 'object' && result !== null && !isError(result)) {
      const first = result.data.slice(0, 3).map((value) => displayText(value, format));
      return `${first.join(', ')}${result.data.length > 3 ? ', …' : ''}`;
    }
    return displayText(result, format);
  }

  // --- Commands ---------------------------------------------------------------------

  /** Runs a command and records it for undo. `after` is what to select once it has run. */
  run(name: string, command: Command, after?: Selection, sheetId = this.activeSheetId): boolean {
    const before = { sheetId: this.activeSheetId, selection: this.selection };
    let undo: Command;
    try {
      this.checkLocks(command);
      undo = this.engine.apply(command);
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
      this.message = error.message;
      this.changed();
      return false;
    }
    this.changes += 1;
    this.forget();
    this.message = null;
    this.goTo(sheetId, after);
    this.record({ name, command, undo, before, after: { sheetId: this.activeSheetId, selection: this.selection } });
    this.clearStaleClip(command);
    this.changed();
    this.emit({ type: 'command', name, command });
    return true;
  }

  private record(entry: HistoryEntry): void {
    const stack = this.recording ?? this.undoStack;
    stack.push(entry);
    if (stack.length > MAX_HISTORY && !this.recording) stack.shift();
    this.redoStack = [];
  }

  private forget(): void {
    this.shapes.clear();
    this.conditional = null;
  }

  /** Several commands, each seeing the result of the one before, that undo as one. */
  transact(name: string, steps: () => void): void {
    if (this.recording) {
      steps();
      return;
    }
    const before = { sheetId: this.activeSheetId, selection: this.selection };
    const entries: HistoryEntry[] = (this.recording = []);
    try {
      steps();
    } finally {
      this.recording = null;
    }
    if (!entries.length) return;
    this.record({
      name,
      command: { type: 'batch', commands: entries.map((entry) => entry.command) },
      undo: { type: 'batch', commands: entries.map((entry) => entry.undo).reverse() },
      before,
      after: { sheetId: this.activeSheetId, selection: this.selection },
    });
  }

  private checkLocks(command: Command): void {
    if (this.ignoreLocks) return;
    if (command.type === 'batch') {
      for (const part of command.commands) {
        this.checkLocks(part);
        // What follows an inserted line is about that line, and the locks have not moved yet.
        if (part.type === 'insertRows' && part.at < findSheet(this.workbook, part.sheetId).rows) return;
        if (part.type === 'insertCols' && part.at < findSheet(this.workbook, part.sheetId).cols) return;
      }
      return;
    }
    if (!('sheetId' in command)) return;
    const refuse = (sheetId: string, touches: (range: CellRange) => boolean): void => {
      const lock = this.workbook.sheets.find((sheet) => sheet.id === sheetId)?.locks.find(({ range }) => touches(range));
      if (lock) throw new CommandError(lock.message);
    };
    switch (command.type) {
      case 'setCells':
        refuse(command.sheetId, (range) => command.cells.some(({ row, col }) => contains(range, row, col)));
        break;
      case 'moveCells': {
        const { range, row, col } = command;
        refuse(command.sheetId, (locked) => intersects(locked, range));
        refuse(command.toSheetId, (locked) => intersects(locked, { r1: row, c1: col, r2: row + range.r2 - range.r1, c2: col + range.c2 - range.c1 }));
        break;
      }
      case 'insertRows':
        refuse(command.sheetId, (range) => range.r1 < command.at && range.r2 >= command.at);
        break;
      case 'insertCols':
        refuse(command.sheetId, (range) => range.c1 < command.at && range.c2 >= command.at);
        break;
      case 'deleteRows':
        refuse(command.sheetId, (range) => range.r1 < command.at + command.count && range.r2 >= command.at);
        break;
      case 'deleteCols':
        refuse(command.sheetId, (range) => range.c1 < command.at + command.count && range.c2 >= command.at);
        break;
      case 'deleteSheet':
        refuse(command.sheetId, () => true);
        break;
      default:
    }
  }

  undo(): void {
    this.step(this.undoStack, this.redoStack, 'undo');
  }

  redo(): void {
    this.step(this.redoStack, this.undoStack, 'redo');
  }

  private step(from: HistoryEntry[], to: HistoryEntry[], direction: 'undo' | 'redo'): void {
    this.cancelEdit();
    const entry = from.pop();
    if (!entry) return;
    this.engine.apply(direction === 'undo' ? entry.undo : entry.command);
    to.push(entry);
    this.changes += 1;
    this.forget();
    this.clip = null;
    this.message = null;
    const place = direction === 'undo' ? entry.before : entry.after;
    this.goTo(place.sheetId, place.selection);
    this.changed();
    this.emit({ type: 'command', name: direction, command: direction === 'undo' ? entry.undo : entry.command });
  }

  /** Makes a sheet active and keeps every selection inside its sheet. */
  private goTo(sheetId: string, selection?: Selection): void {
    const ids = new Set(this.workbook.sheets.map((sheet) => sheet.id));
    if (selection) this.selections.set(sheetId, selection);
    for (const [id, saved] of this.selections) {
      if (!ids.has(id)) this.selections.delete(id);
      else this.selections.set(id, clampSelection(saved, findSheet(this.workbook, id)));
    }
    this.activeSheetId = ids.has(sheetId) ? sheetId : this.workbook.sheets[0].id;
    if (!this.sheet.charts.some(({ id }) => id === this.chartId)) this.chartId = null;
    this.conditional = null;
  }

  /** Cells marked for copying stop being marked once rows move or something is typed over a cut. */
  private clearStaleClip(command: Command): void {
    if (this.clip && command.type !== 'setLines' && (this.clip.cut || command.type !== 'setCells')) this.clip = null;
  }

  // --- Selecting ----------------------------------------------------------------------

  select(selection: Selection): void {
    this.tabStart = null;
    this.setSelection(selection);
  }

  private setSelection(selection: Selection): void {
    const { merges } = this.sheet;
    const whole = merges.length
      ? { ...selection, active: mergeStart(merges, selection.active), ranges: selection.ranges.map((range) => expandRange(merges, range)) }
      : selection;
    this.selections.set(this.activeSheetId, whole);
    this.chartId = null;
    this.message = null;
    this.changed();
    this.emit({ type: 'select', sheetId: this.activeSheetId, selection: whole });
  }

  selectCell(pos: CellPos): void {
    this.select(selectCell(pos));
  }

  extendTo(pos: CellPos): void {
    this.select(extendTo(this.selection, pos));
  }

  addRange(pos: CellPos): void {
    this.select(addRange(this.selection, pos));
  }

  selectLines(axis: Axis, from: number, to: number, how: 'replace' | 'add' = 'replace'): void {
    const { sheet } = this;
    const [lo, hi] = from <= to ? [from, to] : [to, from];
    const range = axis === 'row' ? { r1: lo, c1: 0, r2: hi, c2: sheet.cols - 1 } : { r1: 0, c1: lo, r2: sheet.rows - 1, c2: hi };
    const anchor = axis === 'row' ? { row: from, col: 0 } : { row: 0, col: from };
    const focus = axis === 'row' ? { row: to, col: sheet.cols - 1 } : { row: sheet.rows - 1, col: to };
    const kept = how === 'add' ? this.selection.ranges : [];
    this.select({ active: anchor, anchor, focus, ranges: [...kept, range] });
  }

  /** The block of data around the active cell, then the whole sheet. */
  selectAll(): void {
    const { sheet, selection } = this;
    const block = this.dataBlock(selection.active);
    const current = lastRange(selection);
    const same = (a: CellRange, b: CellRange): boolean => a.r1 === b.r1 && a.c1 === b.c1 && a.r2 === b.r2 && a.c2 === b.c2;
    const isBlock = block.r1 !== block.r2 || block.c1 !== block.c2;
    if (isBlock && !contains(current, block.r1, block.c1) || (isBlock && !same(current, block) && !(contains(current, block.r2, block.c2)))) {
      this.select(selectRange(block, selection.active));
    } else this.select(selectRange({ r1: 0, c1: 0, r2: sheet.rows - 1, c2: sheet.cols - 1 }, selection.active));
  }

  dataBlock(from: CellPos): CellRange {
    const { isFilled } = this.shape;
    const { rows, cols } = this.sheet;
    const range = { r1: from.row, c1: from.col, r2: from.row, c2: from.col };
    const any = (r1: number, c1: number, r2: number, c2: number): boolean => {
      for (let row = Math.max(0, r1); row <= Math.min(rows - 1, r2); row += 1) {
        for (let col = Math.max(0, c1); col <= Math.min(cols - 1, c2); col += 1) if (isFilled(row, col)) return true;
      }
      return false;
    };
    for (let grew = true; grew;) {
      grew = false;
      if (range.r2 + 1 < rows && any(range.r2 + 1, range.c1 - 1, range.r2 + 1, range.c2 + 1)) { range.r2 += 1; grew = true; }
      if (range.r1 > 0 && any(range.r1 - 1, range.c1 - 1, range.r1 - 1, range.c2 + 1)) { range.r1 -= 1; grew = true; }
      if (range.c2 + 1 < cols && any(range.r1 - 1, range.c2 + 1, range.r2 + 1, range.c2 + 1)) { range.c2 += 1; grew = true; }
      if (range.c1 > 0 && any(range.r1 - 1, range.c1 - 1, range.r2 + 1, range.c1 - 1)) { range.c1 -= 1; grew = true; }
    }
    return range;
  }

  move(direction: Direction, { extend = false, jump = false } = {}): void {
    const from = this.edgeOf(extend ? this.selection.focus : this.selection.active, direction);
    const to = (jump ? jumpFrom : stepFrom)(this.shape, from, direction);
    if (extend) this.extendTo(to);
    else this.selectCell(to);
  }

  /** Where a step out of a cell starts: the far side of a merge. */
  private edgeOf(pos: CellPos, direction: Direction): CellPos {
    const { r1, c1, r2, c2 } = this.cellRange(pos);
    if (direction === 'down') return { row: r2, col: pos.col };
    if (direction === 'up') return { row: r1, col: pos.col };
    return { row: pos.row, col: direction === 'right' ? c2 : c1 };
  }

  /** Moves by a number of rows, for Page Up and Page Down. */
  moveRows(count: number, extend = false): void {
    const { selection, shape, sheet } = this;
    const from = extend ? selection.focus : selection.active;
    let row = Math.max(0, Math.min(sheet.rows - 1, from.row + count));
    if (shape.rows.size(row) === 0) row = shape.rows.next(row, count > 0 ? -1 : 1);
    if (extend) this.extendTo({ row, col: from.col });
    else this.selectCell({ row, col: from.col });
  }

  moveTo(place: 'rowStart' | 'rowEnd' | 'sheetStart' | 'sheetEnd', extend = false): void {
    const { selection, sheet, shape } = this;
    const from = extend ? selection.focus : selection.active;
    const used = this.engine.usedSize(sheet.id);
    const firstCol = shape.cols.size(0) ? 0 : shape.cols.next(0, 1);
    let lastInRow = -1;
    for (let col = 0; col < used.cols; col += 1) if (shape.isFilled(from.row, col)) lastInRow = col;
    const to = {
      rowStart: { row: from.row, col: firstCol },
      rowEnd: { row: from.row, col: lastInRow < 0 || from.col >= lastInRow ? sheet.cols - 1 : lastInRow },
      sheetStart: { row: shape.rows.size(0) ? 0 : shape.rows.next(0, 1), col: firstCol },
      sheetEnd: { row: Math.max(0, used.rows - 1), col: Math.max(0, used.cols - 1) },
    }[place];
    if (extend) this.extendTo(to);
    else this.selectCell(to);
  }

  /** Tab and Enter. In a selected block they go round it; otherwise Enter returns under the start of a run of Tabs. */
  advance(direction: Direction): void {
    const { selection, shape } = this;
    if (this.hasMany) {
      const active = cycleWithin(selection, shape, direction === 'up' || direction === 'down', direction === 'down' || direction === 'right' ? 1 : -1);
      this.setSelection({ ...selection, active });
      return;
    }
    const { active } = selection;
    const tabStart = direction === 'left' || direction === 'right' ? (this.tabStart ?? active.col) : null;
    const from = direction === 'down' && this.tabStart !== null ? { row: active.row, col: this.tabStart } : active;
    this.setSelection(selectCell(stepFrom(shape, this.edgeOf(from, direction), direction)));
    this.tabStart = tabStart;
  }

  // --- Editing -------------------------------------------------------------------------

  /** Enter is about to finish a row of entries made with Tab. */
  get inTabRun(): boolean {
    return this.tabStart !== null;
  }

  /** Starts editing the active cell. `text` replaces what is there. */
  beginEdit(text: string | null, source: 'cell' | 'bar' = 'cell'): void {
    const { active } = this.selection;
    const original = this.textAt(active.row, active.col);
    const start = text ?? original;
    this.edit = {
      sheetId: this.activeSheetId,
      row: active.row,
      col: active.col,
      original,
      text: start,
      start: start.length,
      end: start.length,
      mode: text === null ? 'edit' : 'enter',
      source,
      point: null,
      suggestions: null,
      suggestionIndex: 0,
    };
    this.message = null;
    this.suggest();
    this.changed();
  }

  /** Typing, or moving the caret, in either editor. */
  type(text: string, start: number, end: number, source: 'cell' | 'bar'): void {
    if (!this.edit) this.beginEdit(text, source);
    const edit = this.edit!;
    const typed = edit.text !== text;
    if (!typed && edit.start === start && edit.end === end && edit.source === source) return;
    this.edit = { ...edit, text, start, end, source, point: null };
    if (typed) this.suggest();
    else this.edit.suggestions = null;
    this.changed();
  }

  private suggest(): void {
    const { edit } = this;
    if (!edit) return;
    edit.suggestions = edit.start === edit.end ? suggestAt(edit.text, edit.start, this.workbook.names.map((named) => named.name)) : null;
    edit.suggestionIndex = 0;
  }

  setMode(mode: EditState['mode']): void {
    if (!this.edit || this.edit.mode === mode) return;
    this.edit = { ...this.edit, mode, point: null };
    this.changed();
  }

  moveSuggestion(step: 1 | -1): void {
    const { edit } = this;
    if (!edit?.suggestions) return;
    const count = edit.suggestions.items.length;
    this.edit = { ...edit, suggestionIndex: (edit.suggestionIndex + step + count) % count };
    this.changed();
  }

  acceptSuggestion(index = this.edit?.suggestionIndex ?? 0): void {
    const { edit } = this;
    if (!edit?.suggestions) return;
    const { text, caret } = applySuggestion(edit.text, edit.suggestions, edit.suggestions.items[index]);
    this.edit = { ...edit, text, start: caret, end: caret, suggestions: null, point: null };
    this.changed();
  }

  closeSuggestions(): void {
    if (!this.edit?.suggestions) return;
    this.edit = { ...this.edit, suggestions: null };
    this.changed();
  }

  cycleAbsolute(): void {
    const { edit } = this;
    const next = edit && cycleAbsolute(edit.text, edit.end);
    if (!next) return;
    this.edit = { ...edit, text: next.text, start: next.caret, end: next.caret, point: null, suggestions: null };
    this.changed();
  }

  /** Whether clicking the grid now adds a reference to the formula instead of leaving it. */
  get isPointing(): boolean {
    const { edit } = this;
    return edit !== null && (edit.point !== null || (edit.start === edit.end && canInsertRef(edit.text, edit.start)));
  }

  /** Puts a reference to these cells in the formula, or changes the one just added. */
  pointAt(anchor: CellPos, focus: CellPos): void {
    const { edit, sheet } = this;
    if (!edit || !this.isPointing) return;
    const isCell = anchor.row === focus.row && anchor.col === focus.col;
    const range = isCell ? span(mergeStart(sheet.merges, anchor), mergeStart(sheet.merges, anchor)) : span(anchor, focus);
    const corner = (row: number | null, col: number | null) => ({ row, col, absRow: false, absCol: false });
    const one = range.r1 === range.r2 && range.c1 === range.c2;
    const [a, b] = isFullCols(sheet, range) ? [corner(null, range.c1), corner(null, range.c2)]
      : isFullRows(sheet, range) ? [corner(range.r1, null), corner(range.r2, null)]
      : [corner(range.r1, range.c1), corner(range.r2, range.c2)];
    const text = refText({ sheet: this.activeSheetId === edit.sheetId ? undefined : sheet.name, a, ...(one ? {} : { b }) });
    const start = edit.point?.start ?? edit.start;
    const end = edit.point?.end ?? edit.start;
    const caret = start + text.length;
    this.edit = {
      ...edit,
      text: edit.text.slice(0, start) + text + edit.text.slice(end),
      start: caret,
      end: caret,
      suggestions: null,
      point: { start, end: caret, sheetId: this.activeSheetId, anchor, focus },
    };
    this.changed();
  }

  /** Arrow keys while a reference is being chosen. */
  pointMove(direction: Direction, { extend = false, jump = false } = {}): void {
    const { edit } = this;
    if (!edit) return;
    const home = { row: edit.row, col: edit.col };
    const point = edit.point?.sheetId === this.activeSheetId ? edit.point : { anchor: home, focus: home };
    const to = (jump ? jumpFrom : stepFrom)(this.shape, extend ? point.focus : point.anchor, direction);
    this.pointAt(extend ? point.anchor : to, to);
  }

  cancelEdit(): void {
    const { edit } = this;
    if (!edit) return;
    this.edit = null;
    this.goTo(edit.sheetId);
    this.changed();
  }

  /** The cell made by typing `text`, with closing brackets and an automatic format added. */
  private typedCell(text: string, home: Sheet, row: number, col: number): Cell | null {
    const previous = home.cells.get(cellKey(row, col));
    const isText = previous?.style?.numberFormat === PLAIN_TEXT;
    const cell = cellFromInput(isFormula(text) && !isText ? normalizeFormula(closeBrackets(text)) : text, previous);
    return cell ? this.withFormat(cell, home) : null;
  }

  private withFormat(cell: Cell, home: Sheet): Cell {
    if (cell.f === undefined || cell.style?.numberFormat) return cell;
    const numberFormat = inferFormat(this.workbook, home, cell.f);
    return numberFormat ? { ...cell, style: { ...cell.style, numberFormat } } : cell;
  }

  /** Stores what was typed, then moves. */
  commitEdit(then: Direction | null = null): boolean {
    const { edit } = this;
    if (!edit) return true;
    const home = findSheet(this.workbook, edit.sheetId);
    this.edit = null;
    this.goTo(edit.sheetId);
    if (edit.text !== edit.original) {
      const cell = this.typedCell(edit.text, home, edit.row, edit.col);
      const change: Command = { type: 'setCells', sheetId: home.id, cells: [{ row: edit.row, col: edit.col, cell }] };
      const problem = cell && this.refusal(home, edit.row, edit.col, cell);
      if (problem) {
        this.message = problem;
        this.changed();
        return false;
      }
      this.run('typing', change);
      this.emit({ type: 'edit', sheetId: home.id, row: edit.row, col: edit.col, text: edit.text });
    } else this.changed();
    if (then) this.advance(then);
    return true;
  }

  /** Why an input rule turns an entry away, or null. */
  private refusal(home: Sheet, row: number, col: number, cell: Cell): string | null {
    if (!cell.rule?.strict || !hasContent(cell)) return null;
    const result = cell.f === undefined ? cell.v! : this.engine.evaluateFormula(cell.f, home.id, row, col);
    const value = typeof result === 'object' && result !== null && !isError(result) ? result.data[0] : result;
    return inputProblem(this.engine, home.id, row, col, cell.rule, value, cell.style?.numberFormat);
  }

  /** Ctrl+Enter: the same entry in every selected cell, with its references adjusted. */
  commitToSelection(): void {
    const { edit } = this;
    if (!edit) {
      const { active } = this.selection;
      this.fillFrom(active);
      return;
    }
    const home = findSheet(this.workbook, edit.sheetId);
    this.edit = null;
    this.goTo(edit.sheetId);
    const cells = this.selectedCells().map(({ row, col }) => ({
      row,
      col,
      cell: this.typedCell(isFormula(edit.text) ? shiftFormula(closeBrackets(edit.text), row - edit.row, col - edit.col) : edit.text, home, row, col),
    }));
    this.run('fill selection', { type: 'setCells', sheetId: home.id, cells });
    this.emit({ type: 'edit', sheetId: home.id, row: edit.row, col: edit.col, text: edit.text });
  }

  private fillFrom(from: CellPos): void {
    const source = this.sheet.cells.get(cellKey(from.row, from.col)) ?? null;
    const cells = this.selectedCells().map(({ row, col }) => ({
      row, col, cell: source?.f === undefined ? source : { ...source, f: shiftFormula(source.f, row - from.row, col - from.col) },
    }));
    if (cells.length > 1) this.run('fill selection', { type: 'setCells', sheetId: this.activeSheetId, cells });
  }

  private selectedCells(): CellPos[] {
    const seen = new Map<number, CellPos>();
    for (const range of this.selection.ranges) {
      for (let row = range.r1; row <= range.r2; row += 1) {
        for (let col = range.c1; col <= range.c2; col += 1) seen.set(cellKey(row, col), { row, col });
      }
    }
    return [...seen.values()];
  }

  /** Delete: empties the cells and keeps their formats. A ticked checkbox is cleared first, then removed. */
  clearSelection(): void {
    const { sheet, selection } = this;
    const cells: CellChange[] = [];
    for (const [key, cell] of sheet.cells) {
      const row = Math.floor(key / cellKey(1, 0));
      const col = key - cellKey(row, 0);
      if ((cell.f === undefined && cell.v === undefined && !cell.link) || !selection.ranges.some((range) => contains(range, row, col))) continue;
      if (cell.rule?.type === 'checkbox') {
        const { rule: _, ...rest } = cell;
        cells.push({ row, col, cell: cell.v === true ? { ...cell, v: false } : withoutContent(rest) });
      } else cells.push({ row, col, cell: withoutContent(cell) });
    }
    if (cells.length) this.run('clear', { type: 'setCells', sheetId: sheet.id, cells });
  }

  /** Ctrl+; and Ctrl+Shift+; type a fixed date or time. */
  insertNow(kind: 'date' | 'time'): void {
    const now = nowSerial();
    const { active } = this.selection;
    const kept = withoutContent(this.sheet.cells.get(cellKey(active.row, active.col)));
    const cell: Cell = {
      ...kept,
      v: kind === 'date' ? Math.floor(now) : now % 1,
      style: patchStyle(kept?.style, { numberFormat: kind === 'date' ? 'm/d/yyyy' : 'h:mm:ss am/pm' }),
    };
    this.run(`insert ${kind}`, { type: 'setCells', sheetId: this.activeSheetId, cells: [{ ...active, cell }] });
  }

  // --- Filling and moving ------------------------------------------------------------------

  /** Drags the fill handle: `target` includes the source. */
  fill(source: CellRange, target: CellRange, copyOnly = false): void {
    const cells = fillCells(this.sheet, source, target, copyOnly);
    if (cells.length) this.run('fill', { type: 'setCells', sheetId: this.activeSheetId, cells }, selectRange(target, this.selection.active));
  }

  autoFill(): void {
    const { sheet, shape } = this;
    const source = lastRange(this.selection);
    const end = autoFillEnd(shape.isFilled, sheet.rows, sheet.cols, source);
    if (end > source.r2) this.fill(source, { ...source, r2: end });
  }

  /** Ctrl+D and Ctrl+R: copies the first row or column over the rest, or the cell before a single cell. */
  fillToward(direction: 'down' | 'right'): void {
    const range = lastRange(this.selection);
    const down = direction === 'down';
    const isLine = down ? range.r1 === range.r2 : range.c1 === range.c2;
    if (isLine && (down ? range.r1 : range.c1) === 0) return;
    const target = isLine ? { ...range, ...(down ? { r1: range.r1 - 1 } : { c1: range.c1 - 1 }) } : range;
    const source = down ? { ...target, r2: target.r1 } : { ...target, c2: target.c1 };
    const cells = fillCells(this.sheet, source, target, true);
    this.run(`fill ${direction}`, { type: 'setCells', sheetId: this.activeSheetId, cells }, this.selection);
  }

  /** Drags the selected cells to a new place. */
  moveCells(range: CellRange, to: CellPos): void {
    if (range.r1 === to.row && range.c1 === to.col) return;
    const moved = { r1: to.row, c1: to.col, r2: to.row + range.r2 - range.r1, c2: to.col + range.c2 - range.c1 };
    this.run('move cells', { type: 'moveCells', sheetId: this.activeSheetId, range, toSheetId: this.activeSheetId, ...to }, selectRange(moved));
  }

  // --- Clipboard ------------------------------------------------------------------------------

  /** Marks the selection for copying and returns what to put on the clipboard. */
  copy(cut: boolean): { text: string; html: string } | null {
    const { ranges } = this.selection;
    if (ranges.length > 1) {
      this.say('Copy works on one block of cells at a time.');
      return null;
    }
    const used = this.engine.usedSize(this.activeSheetId);
    const [range] = ranges;
    // A whole column is copied only as far as there is data.
    const trimmed = {
      ...range,
      r2: isFullCols(this.sheet, range) ? Math.max(range.r1, used.rows - 1) : range.r2,
      c2: isFullRows(this.sheet, range) ? Math.max(range.c1, used.cols - 1) : range.c2,
    };
    this.clipCount += 1;
    const clip = copyCells(this.engine, this.activeSheetId, trimmed, cut, `${Date.now().toString(36)}-${this.clipCount}`);
    if (!clip.rows.length) {
      this.say('The filter hides every selected row, so there is nothing to copy.');
      return null;
    }
    this.clip = clip;
    this.message = null;
    this.changed();
    this.emit({ type: 'command', name: cut ? 'cut' : 'copy', command: { type: 'batch', commands: [] } });
    return { text: clip.text, html: clipHtml(clip) };
  }

  clearClip(): void {
    if (!this.clip) return;
    this.clip = null;
    this.changed();
  }

  /** Pastes what was last copied in this app. */
  pasteClip(mode: PasteMode = 'all'): void {
    const { clip } = this;
    if (!clip) return;
    if (clip.cut && mode === 'all') {
      const { row, col } = this.pasteCorner();
      const { range } = clip;
      const height = range.r2 - range.r1;
      const width = range.c2 - range.c1;
      const grow = this.growCommands(row + height + 1, col + width + 1);
      if (!grow) return;
      this.run('paste', {
        type: 'batch',
        commands: [...grow, { type: 'moveCells', sheetId: clip.sheetId, range, toSheetId: this.activeSheetId, row, col }],
      }, selectRange({ r1: row, c1: col, r2: row + height, c2: col + width }));
      this.clip = null;
      this.changed();
      return;
    }
    this.placeBlock(clip.cells.length, clip.cells[0].length, mode, (r, c, row, col, old) => {
      const cell = clip.cells[r][c];
      const dRow = row - clip.rows[r];
      const dCol = col - clip.range.c1 - c;
      if (mode === 'format') return this.restyle(old, cell);
      if (mode === 'values') return this.revalue(old, valueCell(clip.values[r][c]));
      return cell?.f === undefined ? cell : { ...cell, f: shiftFormula(cell.f, dRow, dCol) };
    }, clip.merges.map((m) => ({ r1: m.r1 - clip.range.r1, c1: m.c1 - clip.range.c1, r2: m.r2 - clip.range.r1, c2: m.c2 - clip.range.c1 })));
  }

  /** Pastes cells from another program. */
  pasteCells(cells: PastedCell[][], mode: PasteMode = 'all', merges: readonly CellRange[] = []): void {
    if (!cells.length || !cells[0].length) return;
    const width = Math.max(...cells.map((row) => row.length));
    this.placeBlock(cells.length, width, mode, (r, c, row, col, old) => {
      const pasted = cells[r][c] ?? { cell: null };
      const cell = placePasted(pasted, row, col);
      if (mode === 'format') return this.restyle(old, cell);
      // Plain text from outside takes on the look of the cell it lands in.
      return mode === 'values' ? this.revalue(old, cell) : cell && !cell.style ? { ...cell, ...(old?.style ? { style: old.style } : {}) } : cell;
    }, merges);
  }

  private restyle(old: Cell | undefined, source: Cell | null): Cell | null {
    const { style: _, ...content } = old ?? {};
    const next = { ...content, ...(source?.style ? { style: source.style } : {}) };
    return Object.keys(next).length ? next : null;
  }

  private revalue(old: Cell | undefined, source: Cell | null): Cell | null {
    const { f, v } = source ?? {};
    const next = { ...withoutContent(old), ...(f === undefined ? {} : { f }), ...(v === undefined ? {} : { v }) };
    return Object.keys(next).length ? next : null;
  }

  private pasteCorner(): CellPos {
    const range = lastRange(this.selection);
    return { row: range.r1, col: range.c1 };
  }

  /** Commands that make room for a paste, or null when it cannot fit. */
  private growCommands(rows: number, cols: number): Command[] | null {
    const { sheet } = this;
    if (rows > MAX_SHEET_ROWS || cols > MAX_SHEET_COLS) {
      this.say(`That is too big: a sheet can have ${MAX_SHEET_ROWS.toLocaleString('en-US')} rows and ${MAX_SHEET_COLS} columns.`);
      return null;
    }
    return [
      ...(rows > sheet.rows ? [{ type: 'insertRows', sheetId: sheet.id, at: sheet.rows, count: rows - sheet.rows } as const] : []),
      ...(cols > sheet.cols ? [{ type: 'insertCols', sheetId: sheet.id, at: sheet.cols, count: cols - sheet.cols } as const] : []),
    ];
  }

  /** Lays a block of cells at the selection, repeating it when the selection is a whole number of copies. */
  private placeBlock(
    rows: number, cols: number, mode: PasteMode,
    make: (r: number, c: number, row: number, col: number, old: Cell | undefined) => Cell | null,
    sourceMerges: readonly CellRange[] = [],
  ): void {
    const { sheet } = this;
    const turned = mode === 'transpose';
    const height = turned ? cols : rows;
    const width = turned ? rows : cols;
    const commands: Command[] = [];
    let after: Selection | undefined;
    const cells: CellChange[] = [];
    let merges = sheet.merges;
    let needRows = 0;
    let needCols = 0;
    for (const range of this.selection.ranges) {
      const selectedRows = range.r2 - range.r1 + 1;
      const selectedCols = range.c2 - range.c1 + 1;
      const down = isFullCols(sheet, range) ? 1 : selectedRows % height === 0 ? selectedRows / height : 1;
      const across = isFullRows(sheet, range) ? 1 : selectedCols % width === 0 ? selectedCols / width : 1;
      const tiles = selectedRows % height === 0 && selectedCols % width === 0 ? [down, across] : [selectedCols <= width ? down : 1, selectedRows <= height ? across : 1];
      const totalRows = height * tiles[0];
      const totalCols = width * tiles[1];
      for (let i = 0; i < totalRows; i += 1) {
        for (let j = 0; j < totalCols; j += 1) {
          const row = range.r1 + i;
          const col = range.c1 + j;
          const [r, c] = turned ? [j % width, i % height] : [i % height, j % width];
          cells.push({ row, col, cell: make(r, c, row, col, sheet.cells.get(cellKey(row, col))) });
        }
      }
      if (mode !== 'values') {
        const covers = { r1: range.r1, c1: range.c1, r2: range.r1 + totalRows - 1, c2: range.c1 + totalCols - 1 };
        const left = merges.filter((merge) => !intersects(merge, covers));
        for (let i = 0; i < tiles[0] && sourceMerges.length; i += 1) {
          for (let j = 0; j < tiles[1]; j += 1) {
            for (const m of sourceMerges) {
              const [r1, c1, r2, c2] = turned ? [m.c1, m.r1, m.c2, m.r2] : [m.r1, m.c1, m.r2, m.c2];
              const [top, start] = [range.r1 + i * height, range.c1 + j * width];
              left.push({ r1: top + r1, c1: start + c1, r2: top + r2, c2: start + c2 });
            }
          }
        }
        if (left.length !== merges.length || sourceMerges.length) merges = left;
      }
      needRows = Math.max(needRows, range.r1 + totalRows);
      needCols = Math.max(needCols, range.c1 + totalCols);
      after = selectRange({ r1: range.r1, c1: range.c1, r2: range.r1 + totalRows - 1, c2: range.c1 + totalCols - 1 });
    }
    const grow = this.growCommands(needRows, needCols);
    if (!grow) return;
    commands.push(...grow, { type: 'setCells', sheetId: sheet.id, cells }, ...(merges === sheet.merges ? [] : [{ type: 'setFeatures', sheetId: sheet.id, features: { merges } } as const]));
    this.run(mode === 'all' ? 'paste' : `paste ${mode}`, commands.length > 1 ? { type: 'batch', commands } : commands[0], after);
  }

  // --- Rows and columns --------------------------------------------------------------------------

  /** The first and last selected row or column. */
  selectedLines(axis: Axis): [number, number] {
    const range = lastRange(this.selection);
    return axis === 'row' ? [range.r1, range.r2] : [range.c1, range.c2];
  }

  insertLines(axis: Axis, where: 'before' | 'after', count?: number): void {
    const [first, last] = this.selectedLines(axis);
    const amount = count ?? last - first + 1;
    const { sheet } = this;
    if ((axis === 'row' ? sheet.rows : sheet.cols) + amount > (axis === 'row' ? MAX_SHEET_ROWS : MAX_SHEET_COLS)) {
      this.say(`A sheet can have ${MAX_SHEET_ROWS.toLocaleString('en-US')} rows and ${MAX_SHEET_COLS} columns.`);
      return;
    }
    const at = where === 'before' ? first : last + 1;
    // New lines take the size and formats of the ones beside them.
    const beside = where === 'before' ? first : last;
    const info = (axis === 'row' ? sheet.rowInfo : sheet.colInfo).get(beside);
    const lines = info?.size === undefined ? [] : Array.from({ length: amount }, (_, i) => ({ index: at + i, info: { size: info.size } }));
    const styles: CellChange[] = [];
    for (const [key, cell] of sheet.cells) {
      const row = Math.floor(key / cellKey(1, 0));
      const col = key - cellKey(row, 0);
      if (!cell.style || (axis === 'row' ? row : col) !== beside) continue;
      for (let i = 0; i < amount; i += 1) styles.push({ row: axis === 'row' ? at + i : row, col: axis === 'row' ? col : at + i, cell: { style: cell.style } });
    }
    const commands: Command[] = [
      { type: axis === 'row' ? 'insertRows' : 'insertCols', sheetId: sheet.id, at, count: amount },
      ...(lines.length ? [{ type: 'setLines', sheetId: sheet.id, axis, lines } as const] : []),
      ...(styles.length ? [{ type: 'setCells', sheetId: sheet.id, cells: styles } as const] : []),
    ];
    const size = axis === 'row' ? sheet.cols : sheet.rows;
    const after = axis === 'row' ? { r1: at, c1: 0, r2: at + amount - 1, c2: size - 1 } : { r1: 0, c1: at, r2: size - 1, c2: at + amount - 1 };
    this.run(axis === 'row' ? 'insert rows' : 'insert columns', commands.length > 1 ? { type: 'batch', commands } : commands[0], selectRange(after));
  }

  /** Adds rows at the bottom. */
  addRows(count: number): void {
    const { sheet } = this;
    const amount = Math.min(count, MAX_SHEET_ROWS - sheet.rows);
    if (amount < 1) this.say(`A sheet can have at most ${MAX_SHEET_ROWS.toLocaleString('en-US')} rows.`);
    else this.run('add rows', { type: 'insertRows', sheetId: sheet.id, at: sheet.rows, count: amount }, selectCell({ row: sheet.rows, col: 0 }));
  }

  deleteLines(axis: Axis): void {
    const [first, last] = this.selectedLines(axis);
    this.run(axis === 'row' ? 'delete rows' : 'delete columns', {
      type: axis === 'row' ? 'deleteRows' : 'deleteCols', sheetId: this.activeSheetId, at: first, count: last - first + 1,
    });
  }

  private setLines(name: string, axis: Axis, indexes: number[], change: (info: LineInfo) => LineInfo): void {
    const { sheet } = this;
    const all = axis === 'row' ? sheet.rowInfo : sheet.colInfo;
    const lines = indexes.map((index) => {
      const info = change(all.get(index) ?? {});
      return { index, info: info.size === undefined && !info.hidden && !info.filtered ? null : info };
    });
    if (lines.length) this.run(name, { type: 'setLines', sheetId: sheet.id, axis, lines });
  }

  resizeLines(axis: Axis, indexes: number[], size: number | ((index: number) => number)): void {
    let i = 0;
    this.setLines('resize', axis, indexes, ({ hidden: _, ...info }) => {
      const next = typeof size === 'number' ? size : size(indexes[i]);
      i += 1;
      return { ...info, size: Math.round(Math.max(axis === 'row' ? 10 : 20, Math.min(2000, next))) };
    });
  }

  /** Rows go back to fitting their text. */
  autoHeight(indexes: number[]): void {
    this.setLines('fit rows', 'row', indexes, ({ size: _, ...info }) => info);
  }

  hideLines(axis: Axis): void {
    const [first, last] = this.selectedLines(axis);
    const { shape, sheet } = this;
    const layout = axis === 'row' ? shape.rows : shape.cols;
    const total = axis === 'row' ? sheet.rows : sheet.cols;
    let left = 0;
    for (let i = 0; i < total && !left; i += 1) if ((i < first || i > last) && layout.size(i)) left = 1;
    if (!left) {
      this.say(`At least one ${axis === 'row' ? 'row' : 'column'} has to stay visible.`);
      return;
    }
    this.setLines(axis === 'row' ? 'hide rows' : 'hide columns', axis, Array.from({ length: last - first + 1 }, (_, i) => first + i), (info) => ({ ...info, hidden: true }));
  }

  /** Shows hidden lines inside or right beside the selection, or exactly those from `from` to `to`. */
  showLines(axis: Axis, from?: number, to?: number): void {
    const [first, last] = this.selectedLines(axis);
    const all = axis === 'row' ? this.sheet.rowInfo : this.sheet.colInfo;
    let lo = from ?? first;
    let hi = to ?? last;
    if (from === undefined) {
      while (all.get(lo - 1)?.hidden) lo -= 1;
      while (all.get(hi + 1)?.hidden) hi += 1;
    }
    const hidden = [...all].filter(([index, info]) => info.hidden && index >= lo && index <= hi).map(([index]) => index);
    this.setLines(axis === 'row' ? 'show rows' : 'show columns', axis, hidden, ({ hidden: _, ...info }) => info);
  }

  /** Whether any of these lines, or of the selected ones and their neighbours, were hidden by hand. */
  hasHidden(axis: Axis, from = this.selectedLines(axis)[0] - 1, to = this.selectedLines(axis)[1] + 1): boolean {
    const all = axis === 'row' ? this.sheet.rowInfo : this.sheet.colInfo;
    const isHidden = (index: number): boolean => {
      const info = all.get(index);
      return info?.hidden === true && !info.filtered;
    };
    if (to - from > all.size) return [...all.keys()].some((index) => index >= from && index <= to && isHidden(index));
    for (let index = from; index <= to; index += 1) if (isHidden(index)) return true;
    return false;
  }

  freeze(axis: Axis, count: number): void {
    this.run('freeze', { type: 'setFrozen', sheetId: this.activeSheetId, axis, count });
  }

  /** Drags whole rows or columns to sit before line `to`. */
  moveLines(axis: Axis, first: number, last: number, to: number): void {
    if (to >= first && to <= last + 1) return;
    const { sheet } = this;
    const { id: sheetId } = sheet;
    const count = last - first + 1;
    const source = to < first ? first + count : first;
    const info = axis === 'row' ? sheet.rowInfo : sheet.colInfo;
    const lines = Array.from({ length: count }, (_, i) => ({ index: to + i, info: info.get(first + i) ?? null })).filter((line) => line.info);
    const byRow = axis === 'row';
    const start = to < first ? to : to - count;
    const selected = byRow ? { r1: start, c1: 0, r2: start + count - 1, c2: sheet.cols - 1 } : { r1: 0, c1: start, r2: sheet.rows - 1, c2: start + count - 1 };
    const frozen = byRow ? sheet.frozenRows : sheet.frozenCols;
    this.run(byRow ? 'move rows' : 'move columns', {
      type: 'batch',
      commands: [
        { type: byRow ? 'insertRows' : 'insertCols', sheetId, at: to, count },
        ...(lines.length ? [{ type: 'setLines', sheetId, axis, lines } as const] : []),
        {
          type: 'moveCells', sheetId, toSheetId: sheetId, row: byRow ? to : 0, col: byRow ? 0 : to,
          range: byRow ? { r1: source, c1: 0, r2: source + count - 1, c2: sheet.cols - 1 } : { r1: 0, c1: source, r2: sheet.rows - 1, c2: source + count - 1 },
        },
        { type: byRow ? 'deleteRows' : 'deleteCols', sheetId, at: source, count },
        { type: 'setFrozen', sheetId, axis, count: frozen },
      ],
    }, selectRange(selected));
  }

  // --- Sheets -----------------------------------------------------------------------------------------

  showSheet(id: string): void {
    if (id === this.activeSheetId) return;
    // While a formula is waiting for a reference, another tab can be visited to pick one.
    if (this.edit && !this.isPointing) this.commitEdit();
    if (this.edit?.point) this.edit = { ...this.edit, point: null, text: this.edit.text.slice(0, this.edit.point.start) + this.edit.text.slice(this.edit.point.end), start: this.edit.point.start, end: this.edit.point.start };
    this.activeSheetId = id;
    this.chartId = null;
    this.tabStart = null;
    this.changed();
    this.emit({ type: 'select', sheetId: id, selection: this.selection });
  }

  stepSheet(step: 1 | -1): void {
    const { sheets } = this.workbook;
    const next = sheets[sheets.indexOf(this.sheet) + step];
    if (next) this.showSheet(next.id);
  }

  newSheetId(): string {
    const used = new Set(this.workbook.sheets.map((sheet) => sheet.id));
    let n = this.workbook.sheets.length + 1;
    while (used.has(`s${n}`)) n += 1;
    return `s${n}`;
  }

  private freeName(make: (n: number) => string, from = 1): string {
    const used = new Set(this.workbook.sheets.map((sheet) => sheet.name.toLowerCase()));
    let n = from;
    while (used.has(make(n).toLowerCase())) n += 1;
    return make(n);
  }

  addSheet(): void {
    const id = this.newSheetId();
    const name = this.freeName((n) => `Sheet${n}`, this.workbook.sheets.length + 1);
    this.run('add sheet', { type: 'addSheet', sheet: createSheet(id, name), index: this.workbook.sheets.indexOf(this.sheet) + 1 }, undefined, id);
  }

  duplicateSheet(sheetId: string): void {
    const source = findSheet(this.workbook, sheetId);
    const id = this.newSheetId();
    const name = this.freeName((n) => (n === 1 ? `Copy of ${source.name}` : `Copy of ${source.name} ${n}`));
    this.run('duplicate sheet', { type: 'addSheet', sheet: copySheet(source, { id, name }), index: this.workbook.sheets.indexOf(source) + 1 }, undefined, id);
  }

  deleteSheet(sheetId: string): void {
    const index = this.workbook.sheets.findIndex((sheet) => sheet.id === sheetId);
    const next = this.workbook.sheets[index + 1] ?? this.workbook.sheets[index - 1];
    this.run('delete sheet', { type: 'deleteSheet', sheetId }, undefined, sheetId === this.activeSheetId ? next?.id : this.activeSheetId);
  }

  renameSheet(sheetId: string, name: string): boolean {
    const trimmed = name.trim();
    if (trimmed === findSheet(this.workbook, sheetId).name) return true;
    return this.run('rename sheet', { type: 'renameSheet', sheetId, name: trimmed });
  }

  reorderSheet(sheetId: string, index: number): void {
    if (this.workbook.sheets.findIndex((sheet) => sheet.id === sheetId) !== index) this.run('move sheet', { type: 'reorderSheet', sheetId, index });
  }

  colorSheet(sheetId: string, color: string | null): void {
    this.run('colour sheet', { type: 'setSheetColor', sheetId, color });
  }

  setTitle(title: string): void {
    const trimmed = title.trim();
    if (trimmed && trimmed !== this.workbook.title) this.run('rename', { type: 'setTitle', title: trimmed });
  }

  // --- Name box ----------------------------------------------------------------------------------------

  /** What the name box shows: a name, a cell, or the selected range. */
  get place(): string {
    const range = lastRange(this.selection);
    const named = this.workbook.names.find(
      (n) => n.sheetId === this.activeSheetId && n.range && n.range.r1 === range.r1 && n.range.c1 === range.c1 && n.range.r2 === range.r2 && n.range.c2 === range.c2,
    );
    if (named) return named.name;
    const { sheet } = this;
    if (!this.hasMany || (range.r1 === range.r2 && range.c1 === range.c2)) return cellName(range.r1, range.c1);
    if (isFullCols(sheet, range) && !isFullRows(sheet, range)) return `${colName(range.c1)}:${colName(range.c2)}`;
    if (isFullRows(sheet, range) && !isFullCols(sheet, range)) return `${range.r1 + 1}:${range.r2 + 1}`;
    return `${cellName(range.r1, range.c1)}:${cellName(range.r2, range.c2)}`;
  }

  /** Jumps to a cell, range or name, or names the selection when the text is a new name. */
  visit(input: string): boolean {
    const text = input.trim();
    if (!text) return false;
    const named = this.workbook.names.find((n) => n.name.toLowerCase() === text.toLowerCase());
    if (named?.range) {
      this.showRange(named.sheetId, named.range);
      return true;
    }
    try {
      const { ast } = parseFormula(`=${text}`);
      if (ast.type === 'ref') {
        const sheet = ast.sheet === undefined ? this.sheet : this.workbook.sheets.find((s) => s.name.toLowerCase() === ast.sheet!.toLowerCase());
        const range = refRange(ast);
        if (!sheet || range.r1 >= sheet.rows || range.c1 >= sheet.cols) {
          this.say(`${text.toUpperCase()} is beyond the edge of the sheet.`);
          return false;
        }
        this.showRange(sheet.id, { ...range, r2: Math.min(range.r2, sheet.rows - 1), c2: Math.min(range.c2, sheet.cols - 1) });
        return true;
      }
    } catch (error) {
      if (!(error instanceof FormulaSyntaxError)) throw error;
    }
    return this.defineName(text);
  }

  private showRange(sheetId: string, range: CellRange): void {
    this.showSheet(sheetId);
    this.select(selectRange(range));
  }

  deleteName(name: string): void {
    this.run('delete name', { type: 'setNames', names: this.workbook.names.filter((named) => named.name !== name) });
  }

  defineName(name: string): boolean {
    if (!NAME.test(name) || /^([a-z]{1,3}\d+|r\d*c\d*|r|c|true|false)$/i.test(name)) {
      this.say('A name uses letters, digits and underscores, starts with a letter, and cannot look like a cell address.');
      return false;
    }
    const others = this.workbook.names.filter((n) => n.name.toLowerCase() !== name.toLowerCase());
    return this.run('name range', { type: 'setNames', names: [...others, { name, sheetId: this.activeSheetId, range: lastRange(this.selection) }] });
  }
}

