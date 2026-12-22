/** Marks the button, menu or field that a lesson step is about. Cells are marked by the grid. */
import { useEffect } from 'react';
import type { RefObject } from 'react';
import type { Target } from '../../lib/sheets/lessons/types';

const PARTS = { formulaBar: '.ns-bar-text', nameBox: '.ns-name-box', tabs: '.ns-tabs', statistics: '.ns-stats', chart: '.ns-chart', panel: '.ns-panel:not(.ns-lesson)' };
/** Menus and toolbars come and go, so this looks again now and then. */
const LOOK_EVERY = 200;

const isVisible = (element: Element): boolean => {
  const box = element.getBoundingClientRect();
  // What does not fit in the toolbar is still there, below its edge.
  const bar = element.closest('[role=toolbar]')?.getBoundingClientRect();
  return box.width > 0 && (!bar || box.top < bar.bottom - 4);
};

const find = (root: Element, target: Target): Element[] => {
  if ('part' in target) return [...root.querySelectorAll(PARTS[target.part])];
  if (!target.action) return [];
  const found = [...root.querySelectorAll(`[data-action="${target.action}"]`)].filter(isVisible);
  const steps = (target.path ?? []).flatMap((name) => [...root.querySelectorAll(`[data-menu="${name}"]`)]).filter(isVisible);
  // With a button in the toolbar, the way through the menus is not needed until one is open.
  return found.length && !root.querySelector('.ns-menu') ? found : [...found, ...steps];
};

export const useGuide = (rootRef: RefObject<HTMLElement | null>, target: Target | undefined): void => {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !target) return undefined;
    let marked: Element[] = [];
    const mark = (now: Element[]): void => {
      marked.filter((element) => !now.includes(element)).forEach((element) => element.removeAttribute('data-guide'));
      now.forEach((element) => element.setAttribute('data-guide', ''));
      marked = now;
    };
    const look = (): void => mark(find(root, target));
    look();
    const timer = setInterval(look, LOOK_EVERY);
    return () => {
      clearInterval(timer);
      mark([]);
    };
  }, [rootRef, target]);
};
