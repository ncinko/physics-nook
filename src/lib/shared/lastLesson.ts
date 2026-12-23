// Where a reader left off. A lesson page saves its address in the browser, and the home
// page offers it again as a "Continue" link.

import { normalizePath } from '../../utils/paths.ts';

export const LAST_LESSON_KEY = 'physics-nook-last-lesson';

/**
 * The link for a saved address, out of the ones on offer. An address that is no longer
 * one of them, or never was, gives nothing.
 */
export function findLesson<T extends { path: string }>(saved: string | null, lessons: readonly T[]): T | undefined {
  if (!saved) return undefined;
  return lessons.find(({ path }) => normalizePath(path) === normalizePath(saved));
}
