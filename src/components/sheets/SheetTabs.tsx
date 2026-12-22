import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { displayText } from '../../lib/sheets/display';
import type { SelectionStats, Session } from '../../lib/sheets/session';
import type { Sheet } from '../../lib/sheets/workbook';
import type { MenuItem, MenuRequest } from './ContextMenu';

interface SheetTabsProps {
  session: Session;
  onMenu: (request: MenuRequest) => void;
  /** Puts typing back in the grid. */
  onDone: () => void;
}

const COLORS: [name: string, color: string][] = [
  ['Red', '#d93025'], ['Orange', '#e8710a'], ['Yellow', '#f2b600'], ['Green', '#188038'],
  ['Teal', '#12858d'], ['Blue', '#1a73e8'], ['Purple', '#8430ce'], ['Pink', '#d01884'],
];

const STATS: { id: keyof SelectionStats; label: string; needsNumbers: boolean }[] = [
  { id: 'sum', label: 'Sum', needsNumbers: true },
  { id: 'average', label: 'Avg', needsNumbers: true },
  { id: 'min', label: 'Min', needsNumbers: true },
  { id: 'max', label: 'Max', needsNumbers: true },
  { id: 'count', label: 'Count', needsNumbers: false },
  { id: 'numbers', label: 'Count numbers', needsNumbers: false },
];

const statText = (stats: SelectionStats, id: keyof SelectionStats): string =>
  displayText(Number(stats[id].toPrecision(10)));

export default function SheetTabs({ session, onMenu, onDone }: SheetTabsProps) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drop, setDrop] = useState<number | null>(null);
  const [chosen, setChosen] = useState<keyof SelectionStats>('sum');
  const listRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ id: string; startX: number; moved: boolean } | null>(null);
  const { workbook, activeSheetId } = session;

  const openMenu = (sheet: Sheet, x: number, y: number): void => {
    const index = workbook.sheets.indexOf(sheet);
    const item = (id: string, label: string, onSelect: () => void, more: Partial<Extract<MenuItem, { label: string }>> = {}): MenuItem => ({
      label, ...more, onSelect: () => {
        session.emit({ type: 'menu', id });
        onSelect();
      },
    });
    onMenu({
      label: `${sheet.name} actions`, x, y, above: true,
      items: [
        item('rename-sheet', 'Rename', () => setRenaming(sheet.id), { keepFocus: true }),
        item('duplicate-sheet', 'Duplicate', () => session.duplicateSheet(sheet.id)),
        item('delete-sheet', 'Delete', () => session.deleteSheet(sheet.id), { disabled: workbook.sheets.length === 1 }),
        { separator: true },
        item('move-sheet-left', 'Move left', () => session.reorderSheet(sheet.id, index - 1), { disabled: index === 0 }),
        item('move-sheet-right', 'Move right', () => session.reorderSheet(sheet.id, index + 1), { disabled: index === workbook.sheets.length - 1 }),
        { separator: true },
        {
          key: 'colors',
          custom: (close) => (
            <div className="ns-swatches" role="group" aria-label="Tab colour">
              {COLORS.map(([name, color]) => (
                <button
                  key={name} type="button" role="menuitemradio" aria-checked={sheet.color === color} aria-label={name} title={name}
                  tabIndex={-1} style={{ background: color }} onClick={() => { session.colorSheet(sheet.id, color); close(); }}
                />
              ))}
              <button type="button" role="menuitem" className="ns-swatch-none" aria-label="No colour" title="No colour" tabIndex={-1} onClick={() => { session.colorSheet(sheet.id, null); close(); }} />
            </div>
          ),
        },
      ],
    });
  };

  const finishRename = (sheet: Sheet, name: string): void => {
    setRenaming(null);
    session.renameSheet(sheet.id, name);
  };

  /** The place in the row of tabs that the pointer is over, from 0 to the number of tabs. */
  const placeAt = (x: number): number => {
    const tabs = [...(listRef.current?.querySelectorAll('[data-tab]') ?? [])];
    return tabs.filter((tab) => {
      const { left, width } = tab.getBoundingClientRect();
      return x > left + width / 2;
    }).length;
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>, sheet: Sheet): void => {
    if (event.button !== 0 || renaming === sheet.id) return;
    // A formula being typed keeps its caret while a reference is picked on another sheet.
    event.preventDefault();
    session.showSheet(sheet.id);
    if (event.pointerType !== 'touch') {
      drag.current = { id: sheet.id, startX: event.clientX, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      if (!session.edit) onDone();
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>): void => {
    const held = drag.current;
    drag.current = null;
    setDrop(null);
    if (!held?.moved) return;
    const from = workbook.sheets.findIndex((sheet) => sheet.id === held.id);
    const to = placeAt(event.clientX);
    session.reorderSheet(held.id, to > from ? to - 1 : to);
  };

  const stats = session.edit ? null : session.stats();
  const usable = stats ? STATS.filter((stat) => !stat.needsNumbers || stats.numbers > 0) : [];
  const shown = usable.find((stat) => stat.id === chosen) ?? usable.find((stat) => stat.id === 'count');

  return (
    <div className="ns-bottom">
      <button type="button" className="ns-icon" aria-label="Add a sheet" title="Add a sheet" onClick={() => { session.commitEdit(); session.addSheet(); onDone(); }}>
        <Plus aria-hidden="true" size={18} />
      </button>
      <div ref={listRef} role="tablist" aria-label="Sheets" className="ns-tabs">
        {workbook.sheets.map((sheet, index) => {
          const isActive = sheet.id === activeSheetId;
          return (
            <div
              key={sheet.id}
              data-tab={sheet.id}
              className={`ns-tab${isActive ? ' ns-tab-active' : ''}${drop === index ? ' ns-tab-drop' : ''}${drop === workbook.sheets.length && index === drop - 1 ? ' ns-tab-drop-end' : ''}`}
              onContextMenu={(event) => {
                event.preventDefault();
                session.commitEdit();
                session.showSheet(sheet.id);
                openMenu(sheet, event.clientX, event.clientY);
              }}
            >
              {renaming === sheet.id ? (
                <input
                  autoFocus
                  defaultValue={sheet.name}
                  aria-label="Sheet name"
                  maxLength={100}
                  size={Math.max(4, sheet.name.length)}
                  onFocus={(event) => event.target.select()}
                  onBlur={(event) => finishRename(sheet, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== 'Escape') return;
                    event.preventDefault();
                    if (event.key === 'Escape') event.currentTarget.value = sheet.name;
                    onDone();
                  }}
                />
              ) : (
                <>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onPointerDown={(event) => onPointerDown(event, sheet)}
                    onPointerMove={(event) => {
                      const held = drag.current;
                      if (!held) return;
                      held.moved ||= Math.abs(event.clientX - held.startX) > 6;
                      if (held.moved) setDrop(placeAt(event.clientX));
                    }}
                    onPointerUp={onPointerUp}
                    onPointerCancel={() => { drag.current = null; setDrop(null); }}
                    // From the keyboard, or a touch.
                    onClick={() => session.showSheet(sheet.id)}
                    onDoubleClick={() => setRenaming(sheet.id)}
                  >
                    {sheet.name}
                  </button>
                  {isActive ? (
                    <button
                      type="button"
                      className="ns-tab-menu"
                      aria-label={`${sheet.name} actions`}
                      aria-haspopup="menu"
                      onClick={(event) => {
                        const box = event.currentTarget.getBoundingClientRect();
                        session.commitEdit();
                        openMenu(sheet, box.left, box.top - 4);
                      }}
                    >
                      <ChevronDown aria-hidden="true" size={14} />
                    </button>
                  ) : null}
                </>
              )}
              {sheet.color ? <span className="ns-tab-color" style={{ background: sheet.color }} /> : null}
            </div>
          );
        })}
      </div>
      {stats && shown ? (
        <button
          type="button"
          className="ns-stats"
          aria-haspopup="menu"
          title="Figures for the selected cells"
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            onMenu({
              label: 'Figures for the selected cells', x: box.right, y: box.top - 4, above: true,
              items: usable.map((stat) => ({
                label: `${stat.label}: ${statText(stats, stat.id)}`, checked: stat.id === shown.id, onSelect: () => setChosen(stat.id),
              })),
            });
          }}
        >
          {shown.label}: {statText(stats, shown.id)}
          <ChevronDown aria-hidden="true" size={14} />
        </button>
      ) : null}
    </div>
  );
}
