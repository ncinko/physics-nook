import React, { type KeyboardEvent } from 'react';

// Keyboard control for things a reader drags. A canvas has nothing to focus, so
// `KeyboardHandles` lays one invisible button over each draggable point: Tab
// reaches it, a ring shows where it is, and the arrow keys move it. The mouse
// goes straight through to the canvas. An SVG scene can put `tabIndex` and
// `arrowKeyStep` on the handle itself instead.

const STEPS: Record<string, [number, number]> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

/**
 * An arrow key as a step, x to the right and y up, or null for any other key.
 * Shift makes it five steps. Stops the page from scrolling under the scene.
 */
export function arrowKeyStep(event: KeyboardEvent): { x: number; y: number } | null {
  const step = STEPS[event.key];
  if (!step || event.altKey || event.ctrlKey || event.metaKey) return null;
  event.preventDefault();
  const size = event.shiftKey ? 5 : 1;
  return { x: step[0] * size, y: step[1] * size };
}

export interface KeyboardHandle {
  id: string;
  /** What it is, such as "probe point". */
  label: string;
  /** Where it is, as a fraction of the scene from the top left. */
  x: number;
  y: number;
  /** One or five steps, x to the right and y up. */
  onMove: (step: { x: number; y: number }) => void;
  /** Delete or Backspace, where the thing can be taken away. */
  onRemove?: () => void;
}

interface KeyboardHandlesProps {
  /** Drawn width of the canvas in CSS pixels; it is centered in its wrapper. */
  width: number;
  handles: KeyboardHandle[];
}

/** Goes after the canvas, inside a `relative` wrapper. */
export function KeyboardHandles({ width, handles }: KeyboardHandlesProps) {
  return (
    <div
      className="pointer-events-none absolute top-0 left-1/2 h-full max-w-full -translate-x-1/2"
      style={{ width }}
    >
      {handles.map((handle) => (
        <button
          key={handle.id}
          type="button"
          aria-label={`${handle.label}. Arrow keys move it${handle.onRemove ? ', Delete removes it' : ''}.`}
          onKeyDown={(event) => {
            const step = arrowKeyStep(event);
            if (step) {
              handle.onMove(step);
            } else if (handle.onRemove && (event.key === 'Delete' || event.key === 'Backspace')) {
              event.preventDefault();
              handle.onRemove();
            }
          }}
          className="absolute h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-0 bg-transparent p-0 outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--accent-blue)]"
          style={{ left: `${handle.x * 100}%`, top: `${handle.y * 100}%` }}
        />
      ))}
    </div>
  );
}
