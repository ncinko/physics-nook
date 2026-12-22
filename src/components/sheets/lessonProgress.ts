/** How far each lesson is, kept in this browser. The sheet itself is saved with the other files. */
import { NEW_PROGRESS } from '../../lib/sheets/lessons/run';
import type { Progress } from '../../lib/sheets/lessons/run';
import type { Lesson } from '../../lib/sheets/lessons/types';

const KEY = 'nook-sheets-lessons';

/** The steps it was saved with, and the run. After a lesson is rewritten or gets another run, its old place and sheet no longer fit. */
type Saved = Progress & { steps?: string };
const stepsOf = (lesson: Lesson): string => [...lesson.steps.map(({ id }) => id), ...(lesson.runId ? [lesson.runId] : [])].join(' ');

const read = (): Record<string, Saved> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Saved>;
  } catch {
    return {};
  }
};

/** Whether a lesson was ever completed, with any data. */
export const wasFinished = (id: string): boolean => read()[id]?.finished ?? false;

/** null when the lesson has other steps or another run now. */
export const loadProgress = (lesson: Lesson): Progress | null => {
  const saved = read()[lesson.id];
  if (!saved) return NEW_PROGRESS;
  const { steps, ...progress } = saved;
  return steps === stepsOf(lesson) ? progress : null;
};

export const saveProgress = (lesson: Lesson, progress: Progress): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [lesson.id]: { ...progress, steps: stepsOf(lesson) } }));
  } catch {
    // Storage is full or turned off. The lesson works, and starts over next time.
  }
};
