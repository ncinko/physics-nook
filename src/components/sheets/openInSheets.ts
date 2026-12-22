/**
 * Opens data in a new Nook Sheets tab. The page that calls it stays open, so a
 * connected LabQuest stays connected. The spreadsheet code loads on the click.
 */
import type { DataTable } from '../../lib/sheets/handoff';
import type { LessonData } from '../../lib/sheets/lessons/types';

export type OpenResult =
  | { kind: 'opened' }
  /** Saved, but the browser stopped the new tab. */
  | { kind: 'blocked'; href: string }
  | { kind: 'failed'; message: string };

const NOT_SAVED = 'The data could not be saved in this browser, so Nook Sheets did not open. Download the CSV instead.';

/** Opens the tab at once, because browsers block one that is opened after the click. */
const openTab = async (save: () => Promise<{ href: string } | { problem: string }>): Promise<OpenResult> => {
  const tab = window.open('', '_blank');
  const fail = (message: string): OpenResult => {
    tab?.close();
    return { kind: 'failed', message };
  };
  try {
    const saved = await save();
    if ('problem' in saved) return fail(saved.problem);
    if (!tab || tab.closed) return { kind: 'blocked', href: saved.href };
    tab.opener = null;
    tab.location.replace(saved.href);
    return { kind: 'opened' };
  } catch {
    return fail(NOT_SAVED);
  }
};

/** A table as a spreadsheet of its own. Call this directly from a click. */
export const openInSheets = (table: DataTable): Promise<OpenResult> =>
  openTab(async () => {
    const [{ tableProblem, tableWorkbook }, { serializeWorkbook }, { newId, writeFile }] = await Promise.all([
      import('../../lib/sheets/handoff'),
      import('../../lib/sheets/workbook'),
      import('./fileStore'),
    ]);
    const problem = tableProblem(table);
    if (problem) return { problem };
    const id = newId();
    await writeFile(id, table.title, serializeWorkbook(tableWorkbook(table)), 0);
    return { href: `/sheets?open=${id}` };
  });

/** The lesson “Motion sensor data” with the student's own run. Call this directly from a click. */
export const openMotionLesson = (data: LessonData): Promise<OpenResult> =>
  openTab(async () => {
    const { motionProblem, sendMotionRun } = await import('./sendRun');
    const problem = motionProblem(data);
    return problem ? { problem } : { href: await sendMotionRun(data) };
  });
