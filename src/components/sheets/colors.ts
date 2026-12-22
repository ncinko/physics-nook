/** Colour sums for the canvas, and the palette of the colour menus. */

const channels = (hex: string): [number, number, number] => {
  const full = hex.length === 4 ? hex.replace(/[^#]/g, '$&$&') : hex;
  const n = parseInt(full.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const luminance = (hex: string): number => {
  const [r, g, b] = channels(hex).map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

export const isDark = (hex: string): boolean => luminance(hex) < 0.18;

/** Text on a filled cell whose colour nobody chose. */
export const textOn = (fill: string): string => (contrast(fill, '#1f1f1f') >= contrast(fill, '#ffffff') ? '#1f1f1f' : '#ffffff');

const lightened = new Map<string, string>();
/** A colour chosen for white paper, made light enough to be seen on a dark sheet. */
export const onDark = (color: string, background: string): string => {
  const key = color + background;
  let out = lightened.get(key);
  if (out === undefined) {
    out = color;
    for (let mix = 0; contrast(out, background) < 4 && mix <= 1; mix += 0.1) {
      out = `#${channels(color).map((value) => Math.round(value + (255 - value) * mix).toString(16).padStart(2, '0')).join('')}`;
    }
    lightened.set(key, out);
  }
  return out;
};

/** Ten greys, ten strong colours, and lighter and darker rows of those. */
export const PALETTE: { name: string; color: string }[][] = (() => {
  const names = ['Berry', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Sky', 'Blue', 'Purple', 'Magenta'];
  const strong = ['#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#0000ff', '#9900ff', '#ff00ff'];
  const mix = (color: string, toward: number, amount: number): string =>
    `#${channels(color).map((value) => Math.round(value + (toward - value) * amount).toString(16).padStart(2, '0')).join('')}`;
  const greys = ['#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#d9d9d9', '#efefef', '#f3f3f3', '#ffffff'];
  const row = (label: string, toward: number, amount: number): { name: string; color: string }[] =>
    strong.map((color, i) => ({ name: `${label}${label ? ' ' : ''}${label ? names[i].toLowerCase() : names[i]}`, color: mix(color, toward, amount) }));
  return [
    greys.map((color, i) => ({ color, name: i === 0 ? 'Black' : i === 9 ? 'White' : `Grey ${i}` })),
    row('', 0, 0),
    row('Very light', 255, 0.8),
    row('Light', 255, 0.6),
    row('Soft', 255, 0.35),
    row('Dark', 0, 0.3),
    row('Very dark', 0, 0.55),
  ];
})();
