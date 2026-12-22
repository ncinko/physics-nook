/** Moves cells between the session and the browser's clipboard. */
import type { ClipboardEvent } from 'react';
import { copyText } from '../../utils/clipboard';
import { parseTsv, pastedFromHtml, pastedFromText } from '../../lib/sheets/clipboard';
import type { HtmlCell } from '../../lib/sheets/clipboard';
import { styleReader } from './htmlStyle';
import type { PasteMode, Session } from '../../lib/sheets/session';

const isBlock = (node: Element): boolean => /^(P|DIV|LI)$/.test(node.nodeName);

/** Text of a cell with its line breaks. Spaces and new lines in the markup are not content. */
const cellText = (cell: Element): string => {
  let out = '';
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) out += (node.textContent ?? '').replace(/[ \t\r\n]+/g, ' ');
    else if (node.nodeName === 'BR') out += '\n';
    else {
      if (node instanceof Element && isBlock(node) && out && !out.endsWith('\n')) out += '\n';
      node.childNodes.forEach(visit);
    }
  };
  cell.childNodes.forEach(visit);
  return out.replace(/\u00a0/g, ' ').replace(/ *\n */g, '\n').trim();
};

export const readHtmlTable = (html: string): { clipId: string | null; rows: HtmlCell[][] } | null => {
  // Parsing alone runs no scripts and loads no pictures.
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('table');
  if (!table) return null;
  const readStyle = styleReader(doc);
  const span = (cell: Element, name: string): number => Math.max(1, Math.min(1000, Number(cell.getAttribute(name)) || 1));
  const rows = [...table.rows].map((row) =>
    [...row.cells].map((cell): HtmlCell => ({
      text: cellText(cell),
      colSpan: span(cell, 'colspan'),
      rowSpan: span(cell, 'rowspan'),
      value: cell.getAttribute('data-sheets-value') ?? undefined,
      formula: cell.getAttribute('data-sheets-formula') ?? undefined,
      format: cell.getAttribute('data-sheets-numberformat') ?? undefined,
      style: readStyle(cell),
      excelNumber: cell.getAttribute('x:num') ?? undefined,
    })),
  );
  return rows.length ? { clipId: table.getAttribute('data-nook-clip'), rows } : null;
};

export const pasteData = (session: Session, html: string, text: string, mode: PasteMode): void => {
  const { clip } = session;
  const table = html ? readHtmlTable(html) : null;
  if (clip && (table?.clipId ? table.clipId === clip.id : text.replace(/\r\n/g, '\n') === clip.text)) session.pasteClip(mode);
  else if (table) {
    const { cells, merges } = pastedFromHtml(table.rows);
    session.pasteCells(cells, mode, merges);
  } else if (text) session.pasteCells(pastedFromText(parseTsv(text)), mode);
};

/** Copy or cut chosen from a menu, where there is no copy event to fill in. */
export const copyFromMenu = async (session: Session, cut: boolean): Promise<void> => {
  const data = session.copy(cut);
  if (!data) return;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([data.text], { type: 'text/plain' }),
        'text/html': new Blob([data.html], { type: 'text/html' }),
      }),
    ]);
  } catch {
    await copyText(data.text);
  }
};

export const pasteFromMenu = async (session: Session, mode: PasteMode, shortcut: string): Promise<void> => {
  let html = '';
  let text = '';
  try {
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
      if (item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text();
    }
  } catch {
    // Not allowed to read the clipboard: cells copied in this app still work.
    if (session.clip) session.pasteClip(mode);
    else session.say(`The browser did not allow reading the clipboard. Press ${shortcut} instead.`);
    return;
  }
  pasteData(session, html, text, mode);
};

/** Puts the selected cells on the clipboard of a copy or cut event. */
export const copyToEvent = (session: Session, event: ClipboardEvent, cut: boolean): void => {
  event.preventDefault();
  const data = session.copy(cut);
  if (!data) return;
  event.clipboardData.setData('text/plain', data.text);
  event.clipboardData.setData('text/html', data.html);
};
