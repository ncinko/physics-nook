/**
 * Opens a table in a new Nook Sheets tab. The page that calls it stays open, so
 * a connected LabQuest stays connected. The spreadsheet code loads on the click.
 */
import type { DataTable } from '../../lib/sheets/handoff';

export type OpenResult =
  | { kind: 'opened' }
  /** Saved, but the browser stopped the new tab. */
  | { kind: 'blocked'; href: string }
  | { kind: 'failed'; message: string };

const NOT_SAVED = 'The data could not be saved in this browser, so Nook Sheets did not open. Download the CSV instead.';

const load = () =>
  Promise.all([import('../../lib/sheets/handoff'), import('../../lib/sheets/workbook'), import('./fileStore')]);

/** Call this directly from a click: browsers block a tab that is opened later. */
export const openInSheets = async (table: DataTable): Promise<OpenResult> => {
  const tab = window.open('', '_blank');
  let message = NOT_SAVED;
  try {
    const [{ tableProblem, tableWorkbook }, { serializeWorkbook }, { newId, writeFile }] = await load();
    const problem = tableProblem(table);
    if (problem) {
      message = problem;
      throw new Error(problem);
    }
    const id = newId();
    await writeFile(id, table.title, serializeWorkbook(tableWorkbook(table)), 0);
    const href = `/sheets?open=${id}`;
    if (!tab || tab.closed) return { kind: 'blocked', href };
    tab.opener = null;
    tab.location.replace(href);
    return { kind: 'opened' };
  } catch {
    tab?.close();
    return { kind: 'failed', message };
  }
};
