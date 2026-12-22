import { useImperativeHandle, useRef, useState } from 'react';
import type { KeyboardEvent, Ref } from 'react';
import type { App } from './actions';
import { MENU_BAR } from './menus';

export interface MenuBarHandle {
  open: (index: number) => void;
}

interface MenuBarProps {
  app: App;
  ref: Ref<MenuBarHandle>;
  /** Name of the open menu, or null. */
  openName: string | null;
  onClose: () => void;
}

/** File, Edit, View and so on. Each button opens a menu; with one open, moving along the bar opens the others. */
export default function MenuBar({ app, ref, openName, onClose }: MenuBarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const [current, setCurrent] = useState(0);

  const open = (index: number): void => {
    const button = barRef.current!.querySelectorAll('button')[index];
    const box = button.getBoundingClientRect();
    const { name, items } = MENU_BAR[index];
    if (!app.session.commitEdit()) return;
    setCurrent(index);
    app.openMenu({
      label: name, x: box.left, y: box.bottom, items: items(app), anchor: barRef.current,
      onSide: (step) => open((index + step + MENU_BAR.length) % MENU_BAR.length),
    });
  };

  useImperativeHandle(ref, () => ({ open }));

  const onKeyDown = (event: KeyboardEvent): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step) {
      const next = (current + step + MENU_BAR.length) % MENU_BAR.length;
      setCurrent(next);
      barRef.current!.querySelectorAll('button')[next].focus();
    } else if (event.key === 'ArrowDown') open(current);
    else return;
    event.preventDefault();
  };

  return (
    <div ref={barRef} role="menubar" aria-label="Menus" className="ns-menu-bar" onKeyDown={onKeyDown}>
      {MENU_BAR.map(({ name }, index) => (
        <button
          key={name}
          type="button"
          role="menuitem"
          data-menu={name}
          aria-haspopup="menu"
          aria-expanded={openName === name}
          tabIndex={index === current ? 0 : -1}
          onPointerEnter={(event) => {
            if (event.pointerType !== 'touch' && openName !== null && openName !== name && MENU_BAR.some((menu) => menu.name === openName)) open(index);
          }}
          onClick={() => (openName === name ? onClose() : open(index))}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
