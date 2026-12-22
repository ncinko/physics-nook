/** A student's run as it is kept with its lesson sheet, and the lesson built from it. */
import type { Lesson, LessonData } from './types.ts';

export interface StoredRun {
  /** Different for every run that is sent, so that a place in the lesson fits only its own run. */
  id: string;
  data: LessonData;
  /** Title of the spreadsheet that the earlier work on this lesson was moved to. */
  kept?: string;
}

/** JSON writes a missing reading as null. */
export const writeRun = (run: StoredRun): string => JSON.stringify(run);

export const readRun = (text: string | null): StoredRun | null => {
  if (text === null) return null;
  try {
    const { data, ...run } = JSON.parse(text) as StoredRun;
    const position = (data.position as (number | null)[]).map((value) => value ?? Number.NaN);
    return { ...run, data: { ...data, position } };
  } catch {
    return null;
  }
};

/** The lesson for a stored run, or the lesson as written when there is none. */
export const lessonFor = (lesson: Lesson, run: StoredRun | null): Lesson =>
  run && lesson.withData ? { ...lesson.withData(run.data), runId: run.id } : lesson;
