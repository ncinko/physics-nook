import { useEffect, useState } from 'react';

// Some readers set their device to reduce motion because movement on screen
// makes them ill. Animations that start by themselves should not start for them.

const QUERY = '(prefers-reduced-motion: reduce)';

/** The setting right now, for effects that run once. Browser only. */
export const prefersReducedMotion = () => window.matchMedia?.(QUERY).matches ?? false;

/** True while the reader's device asks for less motion. False during the server render. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const query = window.matchMedia(QUERY);
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return reduced;
}

/**
 * Play state for an animation that starts by itself: `useState(true)`, except
 * that it opens paused for a reader who asks for less motion. Play still works.
 */
export function useAutoplay() {
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (prefersReducedMotion()) setPlaying(false);
  }, []);
  return [playing, setPlaying] as const;
}
