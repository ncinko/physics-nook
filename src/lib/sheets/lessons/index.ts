/** All lessons, in the order they are taught. */
import { cells } from './cells.ts';
import { constants } from './constants.ts';
import { shortcuts } from './shortcuts.ts';
import { trials } from './trials.ts';
import type { Lesson } from './types.ts';

export const LESSONS: readonly Lesson[] = [cells, shortcuts, constants, trials];

export const findLesson = (id: string | null): Lesson | null => LESSONS.find((lesson) => lesson.id === id) ?? null;
