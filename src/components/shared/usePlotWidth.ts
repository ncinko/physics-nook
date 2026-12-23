import { useEffect, useRef, useState, type RefObject } from 'react';

/**
 * The width to draw an SVG plot at: the width it is shown, kept between `min` and
 * `max`. Using it for the viewBox keeps labels at their real size on a phone. Past
 * `max` the whole drawing scales up.
 */
export function usePlotWidth<T extends HTMLElement = HTMLDivElement>(
  min = 280,
  max = 960,
): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(max);

  useEffect(() => {
    if (!ref.current) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.round(Math.min(max, Math.max(min, entry!.contentRect.width))));
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [min, max]);

  return [ref, width];
}
