/** Changing how cells look. Every function returns new styles; none changes one in place. */
import type { CellPos, CellRange } from './address.ts';
import { formatGeneral, isDatePattern } from './numberFormat.ts';
import type { Border, Cell, CellStyle, Side } from './workbook.ts';

export const FONTS = ['Arial', 'Calibri', 'Cambria', 'Comic Sans MS', 'Courier New', 'Georgia', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
export const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 18, 24, 36];
export const DEFAULT_SIZE = 10;

/** Pixels for a size in points. The default, 10, is drawn at 13 so that it is crisp. */
export const fontPixels = (size: number = DEFAULT_SIZE): number => (size === DEFAULT_SIZE ? 13 : Math.round((size * 40) / 3) / 10);
export const lineHeight = (size: number = DEFAULT_SIZE): number => Math.round(fontPixels(size) * 1.31);

export const cssFont = (style: CellStyle | undefined): string => {
  const family = style?.font ? `"${style.font}", ` : '';
  return `${style?.italic ? 'italic ' : ''}${style?.bold ? 'bold ' : ''}${fontPixels(style?.size)}px ${family}Arial, "Liberation Sans", sans-serif`;
};

/** null removes a property. */
export type StylePatch = { [K in keyof CellStyle]?: CellStyle[K] | null };

export const patchStyle = (style: CellStyle | undefined, patch: StylePatch): CellStyle | undefined => {
  const next: Record<string, unknown> = { ...style };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined || value === false) delete next[key];
    else next[key] = value;
  }
  return Object.keys(next).length ? (next as CellStyle) : undefined;
};

export const withStyle = (cell: Cell | undefined, style: CellStyle | undefined): Cell | null => {
  const { style: _, ...rest } = cell ?? {};
  const next = style ? { ...rest, style } : rest;
  return Object.keys(next).length ? next : null;
};

export type BorderTarget = 'all' | 'inner' | 'horizontal' | 'vertical' | 'outer' | 'left' | 'top' | 'right' | 'bottom' | 'none';

/** The borders of one cell once `target` has been drawn on `range`. */
export const patchBorders = (style: CellStyle | undefined, range: CellRange, { row, col }: CellPos, target: BorderTarget, border: Border): CellStyle | undefined => {
  if (target === 'none') return patchStyle(style, { borders: null });
  const at: Record<Side, boolean> = { top: row === range.r1, bottom: row === range.r2, left: col === range.c1, right: col === range.c2 };
  const inside = (side: Side): boolean => {
    const vertical = side === 'left' || side === 'right';
    return !at[side] && (target === 'all' || target === 'inner' || target === (vertical ? 'vertical' : 'horizontal'));
  };
  const edge = (side: Side): boolean => at[side] && (target === 'all' || target === 'outer' || target === side);
  const borders = { ...style?.borders };
  for (const side of ['top', 'right', 'bottom', 'left'] as const) if (inside(side) || edge(side)) borders[side] = border;
  return patchStyle(style, { borders: Object.keys(borders).length ? borders : null });
};

export const NUMBER_FORMATS: { id: string; label: string; pattern: string | null; example: number }[] = [
  { id: 'automatic', label: 'Automatic', pattern: null, example: 1000.12 },
  { id: 'text', label: 'Plain text', pattern: '@', example: 1000.12 },
  { id: 'number', label: 'Number', pattern: '#,##0.00', example: 1000.12 },
  { id: 'percent', label: 'Percent', pattern: '0.00%', example: 0.1012 },
  { id: 'scientific', label: 'Scientific', pattern: '0.00E+00', example: 1010 },
  { id: 'accounting', label: 'Accounting', pattern: '$#,##0.00;($#,##0.00)', example: -1000.12 },
  { id: 'currency', label: 'Currency', pattern: '$#,##0.00', example: 1000.12 },
  { id: 'currency-rounded', label: 'Currency rounded', pattern: '$#,##0', example: 1000 },
  { id: 'date', label: 'Date', pattern: 'm/d/yyyy', example: 45361 },
  { id: 'time', label: 'Time', pattern: 'h:mm:ss am/pm', example: 0.6663 },
  { id: 'datetime', label: 'Date and time', pattern: 'm/d/yyyy h:mm:ss', example: 45361.6663 },
  { id: 'duration', label: 'Duration', pattern: '[h]:mm:ss', example: 1.0166 },
];

/** One decimal place more or fewer. `value` gives the starting point when there is no format yet. */
export const changeDecimals = (pattern: string | undefined, step: 1 | -1, value: number | null): string | null => {
  if (pattern === undefined || /^general$/i.test(pattern)) {
    const shown = value === null ? '0' : formatGeneral(value);
    const [mantissa, exponent] = shown.split('E');
    const places = Math.max(0, (mantissa.split('.')[1]?.length ?? 0) + step);
    return `0${places ? `.${'0'.repeat(places)}` : ''}${exponent ? 'E+00' : ''}`;
  }
  if (pattern === '@' || isDatePattern(pattern)) return null;
  return pattern.split(';').map((section) => {
    const point = /\.([0#?]*)/.exec(section);
    // After the last digit, but before any exponent.
    if (!point) return step < 0 ? section : section.replace(/[0#?](?=[^0#?]*(?:E[+-]|$))/i, '$&.0');
    const digits = step > 0 ? `${point[1]}0` : point[1].slice(0, -1);
    return section.slice(0, point.index) + (digits ? `.${digits}` : '') + section.slice(point.index + point[0].length);
  }).join(';');
};

/** Splits text into the lines that fit a width, between words where possible. */
export const wrapText = (text: string, width: number, measure: (text: string) => number): string[] =>
  text.split('\n').flatMap((paragraph) => {
    if (measure(paragraph) <= width) return [paragraph];
    const lines: string[] = [];
    let line = '';
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (line && measure((line + word).trimEnd()) > width) {
        lines.push(line.trimEnd());
        line = '';
      }
      line += word;
      // A single word wider than the cell is broken where it reaches the edge.
      while (measure(line.trimEnd()) > width && line.length > 1) {
        let fits = 1;
        while (fits < line.length - 1 && measure(line.slice(0, fits + 1)) <= width) fits += 1;
        lines.push(line.slice(0, fits));
        line = line.slice(fits);
      }
    }
    return [...lines, line.trimEnd()];
  });
