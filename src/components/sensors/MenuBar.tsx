import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export type MenuEntry =
  | {
      type: 'item';
      id: string;
      label: string;
      /** What the item does or why it is unavailable; shown beside it on hover or focus. */
      detail?: string;
      disabled?: boolean;
      /** Present for a checkbox or radio item; absent for a plain action. */
      checked?: boolean;
      /** A choice among several (default) or an independent on/off switch. */
      kind?: 'radio' | 'checkbox';
      onSelect: () => void;
    }
  | { type: 'separator' }
  | { type: 'heading'; label: string };

export interface MenuDef {
  id: string;
  label: string;
  entries: MenuEntry[];
}

interface MenuBarProps {
  label: string;
  menus: MenuDef[];
  className?: string;
}

// Unavailable items take focus too, so the reason can be read.
const ITEM = '[role^="menuitem"]';

/**
 * A row of drop-down menus: the quiet home for commands that do not need to be
 * on screen all the time. Follows the ARIA menubar pattern: arrow keys move
 * between items and between menus, Escape closes, and a menu opened by hovering
 * another one follows the pointer once any is open.
 */
export default function MenuBar({ label, menus, className = '' }: MenuBarProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const popoverRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const focusFirstOnOpen = useRef(false);
  const baseId = useId();

  useEffect(() => {
    if (openId === null) return undefined;
    const closeOutside = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpenId(null);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [openId]);

  useEffect(() => {
    // Opened from the keyboard: land on the first item so arrows work at once.
    if (openId !== null && focusFirstOnOpen.current) {
      popoverRefs.current[openId]?.querySelector<HTMLElement>(ITEM)?.focus();
    }
    focusFirstOnOpen.current = false;
  }, [openId]);

  const open = (id: string, fromKeyboard = false) => {
    focusFirstOnOpen.current = fromKeyboard;
    setOpenId(id);
  };

  const close = (refocus: boolean) => {
    const id = openId;
    setOpenId(null);
    if (refocus && id) triggerRefs.current[id]?.focus();
  };

  const neighbour = (id: string, step: 1 | -1) => {
    const index = menus.findIndex((menu) => menu.id === id);
    return menus[(index + step + menus.length) % menus.length].id;
  };

  const onTriggerKey = (event: KeyboardEvent, id: string) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (openId === id) {
        // Already open (by mouse, or by arrowing across): step into it directly.
        const items = popoverRefs.current[id]?.querySelectorAll<HTMLElement>(ITEM);
        (event.key === 'ArrowDown' ? items?.[0] : items?.[items.length - 1])?.focus();
      } else {
        open(id, true);
      }
    } else if (event.key === 'Escape') {
      if (openId !== null) {
        event.preventDefault();
        setOpenId(null);
      }
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const next = neighbour(id, event.key === 'ArrowRight' ? 1 : -1);
      triggerRefs.current[next]?.focus();
      if (openId !== null) open(next);
    }
  };

  const onMenuKey = (event: KeyboardEvent, id: string) => {
    const items = Array.from(
      popoverRefs.current[id]?.querySelectorAll<HTMLElement>(ITEM) ?? [],
    );
    const current = items.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      event.preventDefault();
      items[(to + items.length) % items.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        move(current + 1);
        break;
      case 'ArrowUp':
        move(current === -1 ? items.length - 1 : current - 1);
        break;
      case 'Home':
        move(0);
        break;
      case 'End':
        move(items.length - 1);
        break;
      case 'Escape':
        event.preventDefault();
        close(true);
        break;
      case 'Tab':
        setOpenId(null);
        break;
      case 'ArrowRight':
      case 'ArrowLeft': {
        event.preventDefault();
        const next = neighbour(id, event.key === 'ArrowRight' ? 1 : -1);
        triggerRefs.current[next]?.focus();
        open(next, true);
        break;
      }
      default:
    }
  };

  return (
    <div ref={rootRef} role="menubar" aria-label={label} className={`flex items-center gap-1 ${className}`.trim()}>
      {menus.map((menu) => {
        const isOpen = openId === menu.id;
        const menuId = `${baseId}-${menu.id}`;
        return (
          <div key={menu.id} role="none" className="relative">
            <button
              ref={(node) => {
                triggerRefs.current[menu.id] = node;
              }}
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              aria-controls={isOpen ? menuId : undefined}
              onClick={() => (isOpen ? setOpenId(null) : open(menu.id))}
              onMouseEnter={() => {
                if (openId !== null && openId !== menu.id) open(menu.id);
              }}
              onKeyDown={(event) => onTriggerKey(event, menu.id)}
              className={`inline-flex items-center gap-1 rounded-[var(--radius-control)] border px-2.5 py-1 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-elevated)] ${
                isOpen
                  ? 'border-[var(--grid-line)] bg-[var(--surface-elevated)]'
                  : 'border-transparent'
              }`}
            >
              {menu.label}
              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            </button>
            {isOpen ? (
              <div
                id={menuId}
                ref={(node) => {
                  popoverRefs.current[menu.id] = node;
                }}
                role="menu"
                aria-label={menu.label}
                onKeyDown={(event) => onMenuKey(event, menu.id)}
                className="absolute left-0 top-full z-30 mt-1 flex w-56 max-w-[calc(100vw-2rem)] flex-col rounded-[var(--radius-control)] border border-[var(--grid-line)] bg-[color:var(--bg-primary)] bg-[image:linear-gradient(var(--surface-elevated),var(--surface-elevated))] p-1 shadow-lg"
              >
                {menu.entries.map((entry, index) => {
                  if (entry.type === 'separator') {
                    return <hr key={`sep-${index}`} className="my-1 border-0 border-t border-[var(--grid-line)]" />;
                  }
                  if (entry.type === 'heading') {
                    return (
                      <p key={`head-${index}`} className="type-label m-0 px-2 pb-0.5 pt-1.5">
                        {entry.label}
                      </p>
                    );
                  }
                  const isCheck = entry.checked !== undefined;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      role={
                        isCheck
                          ? entry.kind === 'checkbox'
                            ? 'menuitemcheckbox'
                            : 'menuitemradio'
                          : 'menuitem'
                      }
                      aria-checked={isCheck ? entry.checked : undefined}
                      aria-disabled={entry.disabled || undefined}
                      tabIndex={-1}
                      onClick={() => {
                        if (entry.disabled) return;
                        setOpenId(null);
                        entry.onSelect();
                      }}
                      className="group relative flex w-full items-start gap-2 rounded-[calc(var(--radius-control)-0.25rem)] px-2 py-1.5 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--sim-bg)] focus:bg-[var(--sim-bg)] focus:outline-none aria-disabled:cursor-default"
                    >
                      <span className="mt-0.5 inline-block h-4 w-4 shrink-0">
                        {entry.checked ? <Check aria-hidden="true" className="h-4 w-4 text-[var(--accent-blue)]" /> : null}
                      </span>
                      <span className="min-w-0">
                        <span className={`block ${entry.disabled ? 'opacity-50' : ''}`}>{entry.label}</span>
                        {entry.detail ? (
                          <span className="menu-detail type-supporting">{entry.detail}</span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
