/** Puts a student's run into a lesson. Loaded only when a run is sent. */
import { findLesson } from '../../lib/sheets/lessons/index';
import { runProblem } from '../../lib/sheets/lessons/motion';
import { lessonFor, readRun, writeRun } from '../../lib/sheets/lessons/runData';
import type { StoredRun } from '../../lib/sheets/lessons/runData';
import type { LessonData } from '../../lib/sheets/lessons/types';
import { parseWorkbook, serializeWorkbook } from '../../lib/sheets/workbook';
import { CHANNEL, LESSON_FILE, newId, replaceLesson } from './fileStore';

export const motionProblem = runProblem;

/** The earlier work as an ordinary workbook, or null when nothing was changed in it. */
const earlierWork = (data: string, run: string | null): { title: string; data: string } | null => {
  try {
    if (serializeWorkbook(lessonFor(findLesson('motion')!, readRun(run)).workbook()) === data) return null;
    const workbook = parseWorkbook(data);
    workbook.title = `${workbook.title} (earlier work)`;
    return { title: workbook.title, data: serializeWorkbook(workbook) };
  } catch {
    // Saved by a newer version of this page: it cannot be read here.
    return null;
  }
};

/** Starts the motion lesson over with this run, and returns its address. */
export const sendMotionRun = async (data: LessonData): Promise<string> => {
  const run: StoredRun = { id: newId(), data };
  const workbook = lessonFor(findLesson('motion')!, run).workbook();
  const id = `${LESSON_FILE}motion`;
  const revision = await replaceLesson({
    id,
    title: workbook.title,
    data: serializeWorkbook(workbook),
    keep: earlierWork,
    run: (kept) => writeRun(kept === null ? run : { ...run, kept }),
  });
  // A tab that has this lesson open follows.
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage({ id, revision });
  channel.close();
  return '/sheets?lesson=motion';
};
