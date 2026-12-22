/** All lessons, in the order they are taught. */
import { cells } from './cells.ts';
import type { Lesson } from './types.ts';

export const LESSONS: readonly Lesson[] = [cells];

export const findLesson = (id: string | null): Lesson | null => LESSONS.find((lesson) => lesson.id === id) ?? null;
