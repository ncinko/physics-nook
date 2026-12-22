/** Fields shared by the side panels. */
import { useState } from 'react';
import { rangeName } from '../../lib/sheets/address';
import type { Session } from '../../lib/sheets/session';
import ColorChoices from './ColorChoices';

export const selectedText = (session: Session): string => session.selection.ranges.map(rangeName).join(', ');

export function ColorField({ label, value, none, onChange }: { label: string; value: string | null; none?: string; onChange: (color: string | null) => void }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="ns-color-field">
      <button type="button" className="ns-button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <i style={{ background: value ?? 'transparent' }} /> {label}
      </button>
      {isOpen ? <ColorChoices label={label} value={value} none={none} onChange={(color) => { onChange(color); setIsOpen(false); }} /> : null}
    </div>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  placeholder?: string;
  /** Returns false when the text cannot be used; it then stays in the field, marked. */
  onSave: (text: string) => boolean | void;
  /** Puts the setting back to automatic. Left out when it is already. */
  onReset?: () => void;
}

/** Takes effect on Enter or on leaving the field, so that one entry is one step to undo. */
export function TextField({ label, value, placeholder, onSave, onReset }: TextFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [isWrong, setIsWrong] = useState(false);
  const save = (): void => {
    if (draft === null || draft === value) {
      setDraft(null);
      setIsWrong(false);
      return;
    }
    if (onSave(draft) === false) setIsWrong(true);
    else {
      setDraft(null);
      setIsWrong(false);
    }
  };
  return (
    <div className="ns-text-field">
      <label>
        {label}
        <input
          className="ns-field" spellCheck={false} placeholder={placeholder} value={draft ?? value} aria-invalid={isWrong}
          onChange={(event) => { setDraft(event.target.value); setIsWrong(false); }}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              save();
            } else if (event.key === 'Escape' && draft !== null) {
              event.stopPropagation();
              setDraft(null);
              setIsWrong(false);
            }
          }}
        />
      </label>
      {onReset ? <button type="button" className="ns-text-button" aria-label={`${label}: automatic`} onClick={onReset}>Automatic</button> : null}
    </div>
  );
}

/** A number, or nothing for automatic. */
export function NumberField({ label, value, placeholder = 'Automatic', onSave }: { label: string; value: number | undefined; placeholder?: string; onSave: (value: number | undefined) => boolean | void }) {
  return (
    <TextField
      label={label} value={value === undefined ? '' : String(value)} placeholder={placeholder}
      onSave={(text) => {
        if (!text.trim()) return onSave(undefined);
        const number = Number(text);
        return Number.isFinite(number) ? onSave(number) : false;
      }}
    />
  );
}
