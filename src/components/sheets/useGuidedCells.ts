import { useMemo } from 'react';
import type { CellRange } from '../../lib/sheets/address';
import { locate } from '../../lib/sheets/lessons/build';
import type { LessonRun } from '../../lib/sheets/lessons/run';
import type { Session } from '../../lib/sheets/session';

/** The cells that the open step of a lesson is about. */
export const useGuidedCells = (run: LessonRun | null, session: Session): readonly CellRange[] | undefined => {
  const target = run && run.phase !== 'done' ? run.step?.target : undefined;
  const { activeSheetId } = session;
  return useMemo(() => {
    if (!target || !('cells' in target)) return undefined;
    const { sheetId, range } = locate(session.workbook, target.cells);
    return sheetId === activeSheetId ? [range] : undefined;
  }, [target, session, activeSheetId]);
};
