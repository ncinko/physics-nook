import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { SHORTCUTS, shortcutLabel } from '../../lib/sheets/shortcuts';
import { isMac } from './useSession';

/** Every shortcut, straight from the table the keyboard uses. */
export default function ShortcutList({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const mac = isMac();
  const groups = [...new Set(SHORTCUTS.map((shortcut) => shortcut.group))];

  useEffect(() => dialogRef.current?.showModal(), []);

  return (
    <dialog
      ref={dialogRef}
      className="ns-dialog"
      aria-labelledby="ns-shortcuts-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div>
        <header>
          <h2 id="ns-shortcuts-title">Keyboard shortcuts</h2>
          <button type="button" className="ns-icon" aria-label="Close" onClick={() => dialogRef.current?.close()}>
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <div className="ns-shortcuts">
          {groups.map((group) => (
            <section key={group}>
              <h3>{group}</h3>
              <dl>
                {SHORTCUTS.filter((shortcut) => shortcut.group === group).map((shortcut) => (
                  <div key={shortcut.id}>
                    <dt>{shortcut.label}</dt>
                    <dd><kbd>{shortcutLabel(shortcut.id, mac)}</kbd></dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}
