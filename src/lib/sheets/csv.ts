/** Comma and tab separated files. */

/** Reads quoted fields, line breaks inside quotes, and any of , ; or tab. */
export const parseCsv = (input: string): string[][] => {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!text) return [];
  const separator = detectSeparator(text);
  const rows: string[][] = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === separator || char === '\n') {
      rows[rows.length - 1].push(field);
      field = '';
      if (char === '\n') rows.push([]);
    } else field += char;
  }
  rows[rows.length - 1].push(field);
  return rows;
};

/** The separator that splits the first lines into the same number of columns most often. */
const detectSeparator = (text: string): string => {
  const lines = text.split('\n').slice(0, 20).map((line) => line.replace(/"[^"]*"/g, '')).filter((line) => line);
  let best = ',';
  let score = 0;
  for (const separator of ['\t', ',', ';']) {
    const counts = lines.map((line) => line.split(separator).length - 1);
    const usual = counts.filter((count) => count > 0 && count === counts[counts.length - 1]).length;
    if (usual > score) [best, score] = [separator, usual];
  }
  return best;
};

export const toCsv = (rows: readonly (readonly string[])[]): string =>
  rows.map((row) => row.map((text) => (/[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)).join(',')).join('\r\n');
