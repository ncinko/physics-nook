/** Works out which conditional formats and alternating colours apply to a cell. */
import { cellKey, contains } from './address.ts';
import type { CellRange } from './address.ts';
import { conditionValue, meets } from './conditions.ts';
import { displayText } from './display.ts';
import type { Engine } from './engine.ts';
import { shiftFormula } from './rewrite.ts';
import { isArray } from './values.ts';
import type { Scalar } from './values.ts';
import { findSheet } from './workbook.ts';
import type { CellStyle, ConditionalFormat, ScalePoint } from './workbook.ts';

type Scale = { at: number; color: [number, number, number] }[];

const readColor = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const scalePosition = (point: ScalePoint, sorted: readonly number[]): number => {
  if (point.at === 'number') return point.value ?? 0;
  const fraction = point.at === 'min' ? 0 : point.at === 'max' ? 1 : Math.max(0, Math.min(1, (point.value ?? 50) / 100));
  const position = fraction * (sorted.length - 1);
  const low = Math.floor(position);
  return sorted[low] + (position - low) * ((sorted[low + 1] ?? sorted[low]) - sorted[low]);
};

/** Remembers its answers until the next change to the workbook; make a new one after that. */
export class ConditionalStyles {
  private readonly engine: Engine;
  private readonly sheetId: string;
  private readonly scales = new Map<string, Scale | null>();
  private readonly answers = new Map<number, Partial<CellStyle> | null>();

  constructor(engine: Engine, sheetId: string) {
    this.engine = engine;
    this.sheetId = sheetId;
  }

  /** What conditional formats and then alternating colours add to a cell's own style. */
  at(row: number, col: number): Partial<CellStyle> | null {
    const key = cellKey(row, col);
    let answer = this.answers.get(key);
    if (answer === undefined) this.answers.set(key, (answer = this.work(row, col)));
    return answer;
  }

  private work(row: number, col: number): Partial<CellStyle> | null {
    const sheet = findSheet(this.engine.workbook, this.sheetId);
    let out: Partial<CellStyle> | undefined;
    for (const format of sheet.formats) {
      if (!format.ranges.some((range) => contains(range, row, col))) continue;
      const style = this.apply(format, row, col);
      // The first format wins; later ones only fill in what it leaves open.
      if (style) out = { ...style, ...out };
    }
    if (out?.fill === undefined) {
      const band = sheet.banding.find(({ range }) => contains(range, row, col));
      if (band) {
        const line = row - band.range.r1;
        const fill = band.header !== null && line === 0 ? band.header : (line - (band.header === null ? 0 : 1)) % 2 === 0 ? band.first : band.second;
        out = { ...out, fill };
      }
    }
    return out ?? null;
  }

  private read = (text: string, row: number, col: number, start: CellRange): Scalar => {
    if (!text.startsWith('=')) return conditionValue(text);
    const result = this.engine.evaluateFormula(shiftFormula(text, row - start.r1, col - start.c1), this.sheetId, row, col);
    return isArray(result) ? result.data[0] : result;
  };

  private apply(format: ConditionalFormat, row: number, col: number): Partial<CellStyle> | null {
    const value = this.engine.value(this.sheetId, row, col);
    if (format.type === 'single') {
      const sheet = findSheet(this.engine.workbook, this.sheetId);
      const shown = displayText(value, sheet.cells.get(cellKey(row, col))?.style?.numberFormat);
      return meets(format.condition, value, shown, (text) => this.read(text, row, col, format.ranges[0])) ? format.style : null;
    }
    if (typeof value !== 'number') return null;
    let scale = this.scales.get(format.id);
    if (scale === undefined) this.scales.set(format.id, (scale = this.buildScale(format)));
    if (!scale) return null;
    let i = 0;
    while (i < scale.length - 2 && value > scale[i + 1].at) i += 1;
    const [low, high] = [scale[i], scale[i + 1]];
    const t = high.at === low.at ? (value < low.at ? 0 : 1) : Math.max(0, Math.min(1, (value - low.at) / (high.at - low.at)));
    const mixed = low.color.map((from, k) => Math.round(from + (high.color[k] - from) * t));
    return { fill: `#${mixed.map((n) => n.toString(16).padStart(2, '0')).join('')}` };
  }

  private buildScale(format: Extract<ConditionalFormat, { type: 'scale' }>): Scale | null {
    const values: number[] = [];
    for (const range of format.ranges) {
      this.engine.eachValue(this.sheetId, range, (value) => {
        if (typeof value === 'number') values.push(value);
      });
    }
    if (!values.length) return null;
    values.sort((a, b) => a - b);
    return [format.min, ...(format.mid ? [format.mid] : []), format.max].map((point) => ({ at: scalePosition(point, values), color: readColor(point.color) }));
  }
}

