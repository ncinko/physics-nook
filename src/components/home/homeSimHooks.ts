import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';

import { LINE_Y, STAGE_H, STAGE_W } from '../../lib/home/stage';
import { prefersReducedMotion } from '../shared/useReducedMotion';

type StageRef = RefObject<SVGSVGElement | null>;

export interface Point {
  x: number;
  y: number;
}

/** Pointer position in SVG user units. */
export function svgPoint(svg: SVGSVGElement, clientX: number, clientY: number): Point {
  const matrix = svg.getScreenCTM();
  if (!matrix) return { x: 0, y: 0 };
  const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return { x: point.x, y: point.y };
}

/** One CSS pixel in the picture's own units, for art and touch areas that keep their size. */
export function usePixel(stage: StageRef): number {
  const [pixel, setPixel] = useState(1);
  useEffect(() => {
    if (!stage.current) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry!.contentRect.width > 0) setPixel(STAGE_W / entry!.contentRect.width);
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, [stage]);
  return pixel;
}

/**
 * Shifts the picture by a fraction of a pixel so the line lands on whole screen pixels.
 * Otherwise its curves blur across two rows of them and look thinner than its level parts.
 */
export function useSharpLine(stage: StageRef, lineWidth: number): void {
  useEffect(() => {
    const svg = stage.current;
    if (!svg) return undefined;
    const observer = new ResizeObserver(() => {
      svg.style.translate = 'none';
      const box = svg.getBoundingClientRect();
      const edge = box.top + window.scrollY + (box.height * LINE_Y) / STAGE_H - lineWidth / 2;
      const shift = Math.round(edge * devicePixelRatio) / devicePixelRatio - edge;
      svg.style.translate = `0 ${shift.toFixed(3)}px`;
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [stage, lineWidth]);
}

/**
 * Calls `step` with the seconds since the last frame while the picture is on screen.
 * When `step` returns false the picture has come to rest and the frames stop; the
 * returned function starts them again. A picture starts by itself unless the reader
 * asks for less motion, and then it waits to be touched.
 */
export function useSimLoop(stage: StageRef, step: (dt: number) => boolean): () => void {
  const latest = useRef(step);
  const awake = useRef(false);
  const visible = useRef(true);
  const raf = useRef(0);
  const last = useRef<number | null>(null);

  useEffect(() => {
    latest.current = step;
  });

  const schedule = useCallback(() => {
    if (raf.current || !awake.current || !visible.current) return;
    raf.current = requestAnimationFrame((now) => {
      raf.current = 0;
      const dt = last.current === null ? 1 / 60 : Math.min((now - last.current) / 1000, 0.05);
      last.current = now;
      awake.current = latest.current(dt);
      schedule();
    });
  }, []);

  const wake = useCallback(() => {
    if (!awake.current) last.current = null;
    awake.current = true;
    schedule();
  }, [schedule]);

  useEffect(() => {
    if (!stage.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      visible.current = entry!.isIntersecting;
      last.current = null;
      schedule();
    });
    observer.observe(stage.current);
    if (!prefersReducedMotion()) wake();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, [stage, schedule, wake]);

  return wake;
}

/** Pointer handlers for something the reader drags, with positions in SVG user units. */
export function useStageDrag(
  stage: StageRef,
  { start, move, end }: { start?: (at: Point) => void; move: (at: Point) => void; end?: () => void },
) {
  const [held, setHeld] = useState(false);
  const pointer = useRef<number | null>(null);

  const release = (event: PointerEvent<SVGElement>) => {
    if (pointer.current !== event.pointerId) return;
    pointer.current = null;
    setHeld(false);
    end?.();
  };

  return {
    held,
    handlers: {
      onPointerDown: (event: PointerEvent<SVGElement>) => {
        if (event.button !== 0 || pointer.current !== null || !stage.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = event.pointerId;
        setHeld(true);
        start?.(svgPoint(stage.current, event.clientX, event.clientY));
      },
      onPointerMove: (event: PointerEvent<SVGElement>) => {
        if (pointer.current !== event.pointerId || !stage.current) return;
        move(svgPoint(stage.current, event.clientX, event.clientY));
      },
      onPointerUp: release,
      onPointerCancel: release,
    },
  };
}
