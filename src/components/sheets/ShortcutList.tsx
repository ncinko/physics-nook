import { useState } from 'react';
import { SHORTCUTS, shortcutLabel } from '../../lib/sheets/shortcuts';
import Dialog from './Dialog';
import { isMac } from './useSession';

/** Every shortcut, straight from the table the keyboard uses. */
export default function ShortcutList({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const mac = isMac();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = SHORTCUTS.filter((shortcut) => {
    const text = `${shortcut.group} ${shortcut.label} ${shortcutLabel(shortcut.id, mac)}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const groups = [...new Set(found.map((shortcut) => shortcut.group))];

  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} onSubmit={() => false} wide>
      <input className="ns-field" placeholder="Search, for example: bold or Ctrl+Shift" aria-label="Search the shortcuts" data-autofocus value={query} onChange={(event) => setQuery(event.target.value)} />
      <p className="ns-hint" role="status">{found.length === 0 ? 'No shortcut matches.' : query ? `${found.length} found` : 'The browser keeps a few keys for itself, such as those that open and close tabs.'}</p>
      <div className="ns-shortcuts">
        {groups.map((group) => (
          <section key={group}>
            <h3>{group}</h3>
            <dl>
              {found.filter((shortcut) => shortcut.group === group).map((shortcut) => (
                <div key={shortcut.id}>
                  <dt>{shortcut.label}</dt>
                  <dd><kbd>{shortcutLabel(shortcut.id, mac)}</kbd></dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
