/** Reads fonts, colours and borders from cells copied out of Google Sheets, Excel or a web page. */
import { FONTS } from '../../lib/sheets/styles';
import type { Border, CellStyle, Side } from '../../lib/sheets/workbook';

let context: CanvasRenderingContext2D | null = null;

/** Any CSS colour as #rrggbb, or null for none and for see-through ones. */
const hexColor = (color: string): string | null => {
  if (!color || /^(transparent|inherit|initial|windowtext|currentcolor|none)$/i.test(color)) return null;
  context ??= document.createElement('canvas').getContext('2d')!;
  context.fillStyle = '#010203';
  context.fillStyle = color;
  const read = String(context.fillStyle);
  return read.startsWith('#') && read !== '#010203' ? read : null;
};

/** Excel puts its styles in classes. Rules for every cell at once are its defaults, and left out. */
const classRules = (doc: Document): { selector: string; style: CSSStyleDeclaration }[] =>
  [...doc.querySelectorAll('style')].flatMap((element) => {
    const sheet = new CSSStyleSheet();
    try {
      sheet.replaceSync((element.textContent ?? '').replace(/<!--|-->/g, ''));
    } catch {
      return [];
    }
    return [...sheet.cssRules].flatMap((rule) => (rule instanceof CSSStyleRule && rule.selectorText.includes('.') ? [{ selector: rule.selectorText, style: rule.style }] : []));
  });

/** Excel's own number formats, such as "0\.00", which browsers leave out of a parsed style sheet. */
const classFormats = (doc: Document): Map<string, string> => {
  const formats = new Map<string, string>();
  const css = [...doc.querySelectorAll('style')].map((element) => element.textContent ?? '').join('\n');
  for (const [, name, body] of css.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) {
    const format = /mso-number-format:\s*"((?:[^"\\]|\\[\s\S])*)"/.exec(body)?.[1].replace(/\\([\s\S])/g, '$1');
    // Formats that Excel knows by name, such as "Short Date", have no pattern to read.
    if (format && /^[^a-z]*$/i.test(format.replace(/"[^"]*"|E\+|[ymdhs]/gi, ''))) formats.set(name, format);
  }
  return formats;
};

const readBorder = (style: CSSStyleDeclaration, side: Side): Border | null => {
  const kind = style.getPropertyValue(`border-${side}-style`);
  const width = parseFloat(style.getPropertyValue(`border-${side}-width`)) * (style.getPropertyValue(`border-${side}-width`).endsWith('pt') ? 4 / 3 : 1);
  if (!kind || kind === 'none' || kind === 'hidden' || width === 0) return null;
  const color = hexColor(style.getPropertyValue(`border-${side}-color`)) ?? '#000000';
  const name = kind === 'double' ? 'double' : kind === 'dashed' ? 'dashed' : kind === 'dotted' ? 'dotted' : width >= 2.5 ? 'thick' : width >= 1.5 ? 'medium' : 'thin';
  return { style: name, color };
};

export const styleReader = (doc: Document): ((cell: HTMLElement) => CellStyle | undefined) => {
  const rules = classRules(doc);
  const formats = classFormats(doc);
  return (cell) => {
    const out: CellStyle = {};
    for (const name of cell.classList) if (formats.has(name)) out.numberFormat = formats.get(name);
    const borders: CellStyle['borders'] = {};
    // Later ones win: classes first, then what is written on the cell, then bold and such inside it.
    const inner = cell.children.length === 1 && cell.textContent === cell.children[0].textContent ? (cell.children[0] as HTMLElement) : null;
    const sources = [...rules.filter(({ selector }) => cell.matches(selector)).map(({ style }) => style), cell.style, ...(inner?.style ? [inner.style] : [])];
    for (const style of sources) {
      const weight = style.fontWeight;
      if (weight) out.bold = weight === 'bold' || Number(weight) >= 600;
      if (style.fontStyle) out.italic = style.fontStyle === 'italic';
      const line = style.textDecorationLine || style.textDecoration;
      if (line) {
        out.underline = line.includes('underline');
        out.strike = line.includes('line-through');
      }
      const color = hexColor(style.color);
      if (color) out.color = color;
      const fill = hexColor(style.backgroundColor);
      if (fill) out.fill = fill;
      const font = FONTS.find((name) => style.fontFamily.toLowerCase().split(',')[0].replace(/["']/g, '').trim() === name.toLowerCase());
      if (font) out.font = font;
      const size = /^([\d.]+)(pt|px)$/.exec(style.fontSize);
      if (size) out.size = Math.round(Number(size[1]) * (size[2] === 'px' ? 0.75 : 1));
      if (['left', 'center', 'right'].includes(style.textAlign)) out.align = style.textAlign as 'left';
      if (['top', 'middle'].includes(style.verticalAlign)) out.valign = style.verticalAlign as 'top';
      for (const side of ['top', 'right', 'bottom', 'left'] as const) {
        const border = readBorder(style, side);
        if (border) borders[side] = border;
      }
    }
    if (cell.querySelector(':scope > b, :scope > strong')) out.bold = true;
    // Black on white is how a cell looks with no format at all, and must follow a dark theme.
    if (out.color === '#000000') delete out.color;
    if (out.fill === '#ffffff') delete out.fill;
    if (out.font === 'Arial') delete out.font;
    if (out.size === 10 || (out.size !== undefined && (out.size < 6 || out.size > 100))) delete out.size;
    for (const key of ['bold', 'italic', 'underline', 'strike'] as const) if (!out[key]) delete out[key];
    if (Object.keys(borders).length) out.borders = borders;
    return Object.keys(out).length ? out : undefined;
  };
};
