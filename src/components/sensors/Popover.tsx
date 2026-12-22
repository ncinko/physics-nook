import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';

interface PopoverProps {
  label: string;
  /** What it opened from: it sits beside this, and clicking this does not close it. */
  anchor: () => Element | null;
  side?: 'below' | 'left' | 'right' | 'above';
  onClose: () => void;
  className?: string;
  children: ReactNode;
}

const GAP = 6;
const EDGE = 8;

/**
 * A small panel opened from a control. It is shown in the browser's top layer,
 * so neither a scrolling column nor the edge of the simulation can cut it off,
 * in fullscreen as well. Closes on Escape, returning focus to what opened it, or
 * on a click anywhere outside.
 */
export default function Popover({
  label,
  anchor,
  side = 'below',
  onClose,
  className = '',
  children,
}: PopoverProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  // The lab redraws many times a second; the effects below must not follow it.
  const latest = useRef({ anchor, onClose });
  latest.current = { anchor, onClose };

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    root.showPopover?.();

    const place = () => {
      const from = latest.current.anchor()?.getBoundingClientRect();
      if (!from) return;
      const { offsetWidth: width, offsetHeight: height } = root;
      let left = from.left;
      let top = from.bottom + GAP;
      if (side === 'left') {
        left = from.left - width - GAP;
        top = from.top;
        // No room beside it: drop below instead.
        if (left < EDGE) {
          left = from.left;
          top = from.bottom + GAP;
        }
      } else if (side === 'right') {
        left = from.right + GAP;
        top = from.top + (from.height - height) / 2;
      } else if (side === 'above') {
        left = from.left + (from.width - width) / 2;
        top = from.top - height - GAP;
      }
      root.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE))}px`;
      root.style.top = `${Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE))}px`;
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(root);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      resized.disconnect();
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [side]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || latest.current.anchor()?.contains(target)) return;
      latest.current.onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      const opener = latest.current.anchor() as HTMLElement | SVGElement | null;
      latest.current.onClose();
      opener?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    rootRef.current?.querySelector<HTMLElement>('input, select, button')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      popover="manual"
      role="dialog"
      aria-label={label}
      className={`fixed inset-auto m-0 flex max-w-[calc(100vw-1rem)] flex-col gap-3 rounded-[var(--radius-control)] border border-[var(--grid-line)] bg-[color:var(--bg-primary)] bg-[image:linear-gradient(var(--surface-elevated),var(--surface-elevated))] p-3 text-sm text-[var(--text-primary)] shadow-lg ${className}`.trim()}
    >
      {children}
    </div>
  );
}
