import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

export interface MenuAction {
  /** So that a lesson can point at it. */
  id?: string;
  label: string;
  onSelect: () => void;
  shortcut?: string;
  /** Shown at the right in place of a shortcut. */
  hint?: string;
  title?: string;
  disabled?: boolean;
  checked?: boolean;
  /** The item moves the focus itself. */
  keepFocus?: boolean;
}

export type MenuItem =
  | MenuAction
  | { separator: true }
  | { heading: string }
  | { label: string; items: () => MenuItem[]; disabled?: boolean }
  | { custom: (close: () => void) => ReactNode; key: string };

export interface MenuRequest {
  label: string;
  x: number;
  y: number;
  /** Open upwards, for menus along the bottom of the window. */
  above?: boolean;
  items: MenuItem[];
  /** What opened it. Pressing that again closes the menu. */
  anchor?: Element | null;
  /** In a menu bar: the arrow keys go on to the menu beside this one. */
  onSide?: (step: 1 | -1) => void;
  /** Holds a form, not a list of commands. */
  isForm?: boolean;
}

interface ContextMenuProps extends MenuRequest {
  /** `refocus` is false when the chosen item moves the focus itself. */
  onClose: (refocus: boolean) => void;
}

const EDGE = 4;

const buttonsOf = (root: HTMLElement | null): HTMLButtonElement[] =>
  [...(root?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])].filter((button) => button.closest('.ns-menu') === root);

/** A menu opened at a point: arrow keys move, Enter chooses, Escape closes. */
export default function ContextMenu({ label, x, y, above = false, items, anchor, onSide, isForm = false, onClose }: ContextMenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const { offsetWidth: width, offsetHeight: height } = root;
    root.style.left = `${Math.max(EDGE, Math.min(x, window.innerWidth - width - EDGE))}px`;
    root.style.top = `${Math.max(EDGE, Math.min(above ? y - height : y, window.innerHeight - height - EDGE))}px`;
    if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
  }, [x, y, above, items]);

  useEffect(() => {
    const outside = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !anchor?.contains(target)) close.current(false);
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
  }, [anchor]);

  return (
    <div
      ref={rootRef}
      role={isForm ? 'dialog' : 'menu'}
      aria-label={label}
      tabIndex={-1}
      className={`ns-menu${isForm ? ' ns-form-menu' : ''}`}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === 'Escape' || (event.key === 'Tab' && !isForm)) {
          event.preventDefault();
          onClose(true);
        } else if (!isForm) moveInMenu(event, rootRef.current, onSide);
      }}
    >
      <MenuItems items={items} onClose={onClose} />
    </div>
  );
}

const moveInMenu = (event: KeyboardEvent, root: HTMLElement | null, onSide?: (step: 1 | -1) => void): void => {
  const target = event.target as HTMLElement;
  if (target.matches('input, select, textarea')) return;
  const buttons = buttonsOf(root);
  const current = document.activeElement as HTMLButtonElement;
  const at = buttons.indexOf(current);
  // Swatches and the like sit in rows, so there the side arrows move too.
  const inGrid = current?.closest('.ns-choices') !== null && at >= 0;
  const across = inGrid ? Math.max(1, buttons.filter((button) => button.parentElement === current.parentElement && button.offsetTop === current.offsetTop).length) : 1;
  const step = { ArrowDown: inGrid ? across : 1, ArrowUp: inGrid ? -across : -1, ArrowRight: inGrid ? 1 : 0, ArrowLeft: inGrid ? -1 : 0 }[event.key];
  if (step) buttons.at(at < 0 ? (step > 0 ? 0 : -1) : Math.max(-1, at + step) % buttons.length)?.focus();
  else if (event.key === 'Home') buttons[0]?.focus();
  else if (event.key === 'End') buttons.at(-1)?.focus();
  else if (onSide && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) onSide(event.key === 'ArrowLeft' ? -1 : 1);
  else if (/^[a-z]$/i.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
    // Typing a letter goes to the next item that starts with it.
    const order = [...buttons.slice(at + 1), ...buttons.slice(0, at + 1)];
    order.find((button) => button.textContent?.trim().toLowerCase().startsWith(event.key.toLowerCase()))?.focus();
  } else return;
  event.preventDefault();
  event.stopPropagation();
};

function MenuItems({ items, onClose }: { items: MenuItem[]; onClose: (refocus: boolean) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  return items.map((item, index) => {
    if ('separator' in item) return <hr key={`line-${index}`} />;
    if ('heading' in item) return <p key={item.heading} className="ns-menu-heading">{item.heading}</p>;
    if ('custom' in item) return <div key={item.key}>{item.custom(() => onClose(true))}</div>;
    if ('items' in item) {
      return <SubMenu key={item.label} item={item} isOpen={open === index} onOpen={(isOpen) => setOpen((now) => (isOpen ? index : now === index ? null : now))} onClose={onClose} />;
    }
    return (
      <button
        key={`${item.label}-${index}`}
        type="button"
        role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-checked={item.checked}
        data-action={item.id}
        tabIndex={-1}
        disabled={item.disabled}
        title={item.title}
        onPointerEnter={(event) => {
          setOpen(null);
          event.currentTarget.focus({ preventScroll: true });
        }}
        onClick={() => {
          onClose(!item.keepFocus);
          item.onSelect();
        }}
      >
        <span>{item.checked === undefined ? null : <i aria-hidden="true">{item.checked ? '✓' : ''}</i>}{item.label}</span>
        {item.shortcut || item.hint ? <kbd>{item.shortcut ?? item.hint}</kbd> : null}
      </button>
    );
  });
}

interface SubMenuProps {
  item: { label: string; items: () => MenuItem[]; disabled?: boolean };
  isOpen: boolean;
  onOpen: (isOpen: boolean) => void;
  onClose: (refocus: boolean) => void;
}

function SubMenu({ item, isOpen, onOpen, onClose }: SubMenuProps) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const byKeyboard = useRef(false);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!isOpen || !menu) return;
    const box = buttonRef.current!.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = menu;
    // To the right, or to the left, or on a phone over the menu it came from.
    const left = box.right + width + EDGE <= window.innerWidth ? box.right - 2 : box.left - width >= EDGE ? box.left - width + 2 : Math.max(EDGE, window.innerWidth - width - EDGE);
    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(EDGE, Math.min(box.top - 4, window.innerHeight - height - EDGE))}px`;
    if (byKeyboard.current) buttonsOf(menu)[0]?.focus();
    byKeyboard.current = false;
  }, [isOpen]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        role="menuitem"
        data-menu={item.label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        tabIndex={-1}
        disabled={item.disabled}
        onPointerEnter={(event) => {
          if (event.pointerType === 'touch') return;
          event.currentTarget.focus({ preventScroll: true });
          onOpen(true);
        }}
        onClick={(event) => {
          // Enter and Space arrive as a click with no pointer behind it.
          byKeyboard.current = event.detail === 0;
          onOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowRight') return;
          event.preventDefault();
          event.stopPropagation();
          byKeyboard.current = true;
          if (isOpen) buttonsOf(menuRef.current)[0]?.focus();
          else onOpen(true);
        }}
      >
        <span>{item.label}</span>
        <ChevronRight aria-hidden="true" size={15} />
      </button>
      {isOpen ? (
        <div
          ref={menuRef}
          id={id}
          role="menu"
          aria-label={item.label}
          tabIndex={-1}
          className="ns-menu"
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' && !(event.target as Element).closest('.ns-choices')) {
              event.preventDefault();
              event.stopPropagation();
              onOpen(false);
              buttonRef.current?.focus();
            } else moveInMenu(event, menuRef.current);
          }}
        >
          <MenuItems items={item.items()} onClose={onClose} />
        </div>
      ) : null}
    </>
  );
}
