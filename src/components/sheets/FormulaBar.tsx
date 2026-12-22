import { useEffect, useId, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { KeyboardEvent, RefObject } from 'react';
import type { Session } from '../../lib/sheets/session';
import FormulaText from './FormulaText';

interface FormulaBarProps {
  session: Session;
  nameRef: RefObject<HTMLInputElement | null>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onLeave: () => void;
}

/** The name box, and the full content of the active cell. */
export default function FormulaBar({ session, nameRef, inputRef, onKeyDown, onLeave }: FormulaBarProps) {
  const names = useId();
  const { place, workbook } = session;
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => setDraft(null), [place]);

  return (
    <div className="ns-formula-bar">
      <input
        ref={nameRef}
        className="ns-name-box"
        value={draft ?? place}
        list={names}
        aria-label="Name box: type a cell to go to it, or a name for the selected cells"
        title="Go to a cell, or name the selected cells"
        spellCheck={false}
        autoComplete="off"
        onFocus={(event) => {
          session.commitEdit();
          event.target.select();
        }}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => setDraft(null)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          // The focus is about to move to the grid, which must not get this key too.
          event.preventDefault();
          if (event.key === 'Enter') {
            if (draft === null || session.visit(draft)) onLeave();
          } else onLeave();
        }}
      />
      <datalist id={names}>
        {workbook.names.map((named) => <option key={named.name} value={named.name} />)}
      </datalist>
      <span className="ns-fx" aria-hidden="true">fx</span>
      <FormulaText session={session} source="bar" inputRef={inputRef} label="Formula bar" className="ns-bar-text" onKeyDown={onKeyDown} />
      {session.edit ? (
        <div className="ns-finish">
          <button type="button" className="ns-icon" aria-label="Cancel" onClick={() => { session.cancelEdit(); onLeave(); }}><X aria-hidden="true" size={20} /></button>
          <button type="button" className="ns-icon" aria-label="Done" onClick={() => { session.commitEdit(); onLeave(); }}><Check aria-hidden="true" size={20} /></button>
        </div>
      ) : null}
    </div>
  );
}
