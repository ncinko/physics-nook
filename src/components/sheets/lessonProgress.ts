/** How far each lesson is, kept in this browser. The sheet itself is saved with the other files. */
import { NEW_PROGRESS } from '../../lib/sheets/lessons/run';
import type { Progress } from '../../lib/sheets/lessons/run';

const KEY = 'nook-sheets-lessons';

const read = (): Record<string, Progress> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Progress>;
  } catch {
    return {};
  }
};

export const loadProgress = (id: string): Progress => ({ ...NEW_PROGRESS, ...read()[id] });

export const saveProgress = (id: string, progress: Progress): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: progress }));
  } catch {
    // Storage is full or turned off. The lesson works, and starts over next time.
  }
};
