import { normalizePath } from '../utils/paths';
import { interactiveEntries } from './interactives';
import { modules } from './modules';

// A lesson marked `noindex` is a draft. Its interactives can stay registered in
// interactives.ts, but the catalog and the search palette leave them out until
// the lesson is published.
const draftLessonPaths = new Set(
  modules
    .flatMap((module) => module.pages)
    .filter((page) => page.seo.noindex)
    .map((page) => normalizePath(page.href)),
);

export const publicInteractiveEntries = interactiveEntries.filter(
  (entry) => !draftLessonPaths.has(normalizePath(entry.href.split('#')[0])),
);
