import { normalizePath } from '../../utils/paths.ts';
import { findLab } from './units.ts';
import type { ModulePage, ModulePathGroup } from './types';

export interface TextbookProgressionEntry {
  group: ModulePathGroup;
  groupIndex: number;
  page: ModulePage;
  pageIndex: number;
}

export interface TextbookProgression {
  current: TextbookProgressionEntry;
  previous?: TextbookProgressionEntry;
  next?: TextbookProgressionEntry;
  crossesModule: boolean;
  crossesModuleBackward: boolean;
}

export interface LessonNeighbor {
  href: string;
  title: string;
  shortTitle?: string;
  eyebrow: string;
}

export interface LessonNeighbors {
  previous?: LessonNeighbor;
  next?: LessonNeighbor;
}

const toNeighbor = (page: ModulePage, eyebrow: string): LessonNeighbor => ({
  href: page.href,
  title: page.title,
  shortTitle: page.shortTitle,
  eyebrow,
});

/** Previous/next navigation over an ordered list of module groups. */
export const createProgression = (groups: ModulePathGroup[]) => {
  const entries: TextbookProgressionEntry[] = groups.flatMap((group, groupIndex) =>
    group.pages.map((page, pageIndex) => ({ group, groupIndex, page, pageIndex })),
  );

  const getProgressByPath = (path: string): TextbookProgression | undefined => {
    const normalizedPath = normalizePath(path);
    const currentIndex = entries.findIndex(
      ({ page }) =>
        normalizedPath === normalizePath(page.href) ||
        normalizedPath === normalizePath(page.seo.canonicalPath),
    );
    if (currentIndex === -1) return undefined;

    const current = entries[currentIndex];
    const previous = entries[currentIndex - 1];
    const next = entries[currentIndex + 1];

    return {
      current,
      previous,
      next,
      crossesModule: Boolean(next && next.group.id !== current.group.id),
      crossesModuleBackward: Boolean(previous && previous.group.id !== current.group.id),
    };
  };

  // Shared by the top navigator and the bottom pager so both always agree. Pages
  // in the textbook progression step across modules; hidden groups (drafts that
  // aren't in the progression) fall back to neighbors within their own pages.
  const getLessonNeighbors = (path: string, fallbackPages: ModulePage[] = []): LessonNeighbors => {
    // A lab sits beside the sequence: back to the lesson it goes with, or on to
    // the lesson after that one.
    const lab = groups.map((group) => findLab(group, path)).find(Boolean);
    if (lab) {
      return {
        previous: toNeighbor(lab.lesson, 'Back to lesson'),
        next: getLessonNeighbors(lab.lesson.href).next,
      };
    }

    const progress = getProgressByPath(path);
    if (progress) {
      const { previous, next } = progress;
      return {
        previous:
          previous &&
          toNeighbor(
            previous.page,
            progress.crossesModuleBackward
              ? `Previous module: ${previous.group.navLabel}`
              : 'Previous lesson',
          ),
        next:
          next &&
          toNeighbor(
            next.page,
            progress.crossesModule ? `Next module: ${next.group.navLabel}` : 'Next lesson',
          ),
      };
    }

    const normalizedPath = normalizePath(path);
    const index = fallbackPages.findIndex((page) => normalizePath(page.href) === normalizedPath);
    if (index === -1) return {};

    const previous = fallbackPages[index - 1];
    const next = fallbackPages[index + 1];
    return {
      previous: previous && toNeighbor(previous, 'Previous lesson'),
      next: next && toNeighbor(next, 'Next lesson'),
    };
  };

  return { getProgressByPath, getLessonNeighbors };
};
