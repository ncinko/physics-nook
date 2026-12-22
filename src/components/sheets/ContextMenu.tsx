import { useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

export type MenuItem =
  | { label: string; onSelect: () => void; shortcut?: string; disabled?: boolean; checked?: boolean; keepFocus?: boolean }
  | { separator: true }
  | { custom: (close: () => void) => ReactNode; key: string };

export interface MenuRequest {
  label: string;
  x: number;
  y: number;
  /** Open upwards, for menus along the bottom of the window. */
  above?: boolean;
  items: MenuItem[];
}

interface ContextMenuProps extends MenuRequest {
  /** `refocus` is false when the chosen item moves the focus itself. */
  onClose: (refocus: boolean) => void;
}

const EDGE = 4;

/** A menu opened at a point: arrow keys move, Enter chooses, Escape closes. */
export default function ContextMenu({ label, x, y, above = false, items, onClose }: ContextMenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const { offsetWidth: width, offsetHeight: height } = root;
    root.style.left = `${Math.max(EDGE, Math.min(x, window.innerWidth - width - EDGE))}px`;
    root.style.top = `${Math.max(EDGE, Math.min(above ? y - height : y, window.innerHeight - height - EDGE))}px`;
    root.focus({ preventScroll: true });
  }, [x, y, above, items]);

  useEffect(() => {
    const outside = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) close.current(false);
    };
    const leave = (): void => close.current(false);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', leave);
    window.addEventListener('resize', leave);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', leave);
      window.removeEventListener('resize', leave);
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent): void => {
    const buttons = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const go: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 };
    if (event.key in go) buttons.at(go[event.key] % buttons.length)?.focus();
    else if (event.key === 'Escape' || event.key === 'Tab') onClose(true);
    else return;
    event.preventDefault();
  };

  return (
    <div ref={rootRef} role="menu" aria-label={label} tabIndex={-1} className="ns-menu" onKeyDown={onKeyDown} onContextMenu={(event) => event.preventDefault()}>
      {items.map((item, index) => {
        if ('separator' in item) return <hr key={`line-${index}`} />;
        if ('custom' in item) return <div key={item.key}>{item.custom(() => onClose(true))}</div>;
        return (
          <button
            key={item.label}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked}
            tabIndex={-1}
            disabled={item.disabled}
            onPointerEnter={(event) => event.currentTarget.focus({ preventScroll: true })}
            onClick={() => {
              onClose(!item.keepFocus);
              item.onSelect();
            }}
          >
            <span>{item.checked === undefined ? null : <i aria-hidden="true">{item.checked ? '✓' : ''}</i>}{item.label}</span>
            {item.shortcut ? <kbd>{item.shortcut}</kbd> : null}
          </button>
        );
      })}
    </div>
  );
}
