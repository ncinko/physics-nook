import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

interface DividerProps {
  /** Which way it is dragged: across for a column, down for a graph. */
  axis: 'x' | 'y';
  label: string;
  /** Called as a drag starts, to note the sizes it starts from. */
  onStart: () => void;
  /** Total movement since the start, in px. */
  onMove: (delta: number) => void;
  /** Double-click or Enter. */
  onReset: () => void;
  className?: string;
}

const KEY_STEP = 24;

/** The draggable gap between two parts of the lab. Arrow keys move it too. */
export default function Divider({ axis, label, onStart, onMove, onReset, className = '' }: DividerProps) {
  const from = useRef<number | null>(null);
  const position = (event: PointerEvent) => (axis === 'x' ? event.clientX : event.clientY);

  const onKeyDown = (event: KeyboardEvent) => {
    const [less, more] = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    if (event.key === less || event.key === more) {
      event.preventDefault();
      onStart();
      onMove(event.key === more ? KEY_STEP : -KEY_STEP);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      onReset();
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      title="Drag to resize, double-click to reset"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        from.current = position(event);
        onStart();
      }}
      onPointerMove={(event) => {
        if (from.current !== null) onMove(position(event) - from.current);
      }}
      onPointerUp={() => {
        from.current = null;
      }}
      onPointerCancel={() => {
        from.current = null;
      }}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className={`group flex shrink-0 touch-none items-center justify-center outline-none ${
        axis === 'x' ? 'w-3 cursor-col-resize' : 'h-3 cursor-row-resize'
      } ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className={`rounded-full bg-[var(--grid-line)] transition-colors group-hover:bg-[var(--accent-blue)] group-focus-visible:bg-[var(--accent-blue)] ${
          axis === 'x' ? 'h-10 w-1' : 'h-1 w-10'
        }`}
      />
    </div>
  );
}
