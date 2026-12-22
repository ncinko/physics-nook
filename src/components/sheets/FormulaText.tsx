import { useLayoutEffect } from 'react';
import type { KeyboardEvent, ReactNode, Ref, RefObject } from 'react';
import { checkBrackets, coloredRefs, isFormula } from '../../lib/sheets/formulaAssist';
import type { Session } from '../../lib/sheets/session';
import { REF_COLORS } from './gridPainter';

interface FormulaTextProps {
  session: Session;
  source: 'cell' | 'bar';
  inputRef: RefObject<HTMLTextAreaElement | null>;
  boxRef?: Ref<HTMLDivElement>;
  label: string;
  className?: string;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}

/** The text again, with references in the colours of their outlines and brackets marked. */
const colorText = (text: string, caret: number): ReactNode => {
  if (!isFormula(text)) return text;
  const marks = new Map<number, { end: number; className: string }>();
  for (const { ref, color } of coloredRefs(text)) marks.set(ref.start, { end: ref.end, className: `ns-ref-${color % REF_COLORS}` });
  const { pair, unmatched } = checkBrackets(text, caret);
  for (const at of unmatched) if (')}'.includes(text[at])) marks.set(at, { end: at + 1, className: 'ns-bracket-bad' });
  for (const at of pair ?? []) marks.set(at, { end: at + 1, className: 'ns-bracket-pair' });
  const out: ReactNode[] = [];
  let last = 0;
  for (const [start, { end, className }] of [...marks].sort((a, b) => a[0] - b[0])) {
    out.push(text.slice(last, start), <span key={start} className={className}>{text.slice(start, end)}</span>);
    last = end;
  }
  return [...out, text.slice(last)];
};

/**
 * One of the two places a cell is typed: over the cell, or in the formula bar.
 * A coloured copy of the text sits behind a see-through text box, and also
 * makes the box grow with its text.
 */
export default function FormulaText({ session, source, inputRef, boxRef, label, className = '', onKeyDown }: FormulaTextProps) {
  const { edit } = session;
  const { active } = session.selection;
  const text = edit ? edit.text : source === 'bar' ? session.textAt(active.row, active.col) : '';

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || !edit || document.activeElement !== input) return;
    if (input.selectionStart !== edit.start || input.selectionEnd !== edit.end) input.setSelectionRange(edit.start, edit.end);
  });

  const report = (input: HTMLTextAreaElement): void => session.type(input.value, input.selectionStart, input.selectionEnd, source);

  return (
    <div ref={boxRef} className={`ns-text ${className}`}>
      <div aria-hidden="true" className="ns-text-copy">{colorText(text, edit?.end ?? -1)}{'\u200b'}</div>
      <textarea
        ref={inputRef}
        value={text}
        rows={1}
        aria-label={label}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        onChange={(event) => report(event.target)}
        onSelect={(event) => {
          // This can arrive in the middle of a key press, before the box shows the new text.
          const input = event.currentTarget;
          if (session.edit?.text === input.value && document.activeElement === input) report(input);
        }}
        onFocus={() => {
          if (source === 'bar' && !session.edit) session.beginEdit(null, 'bar');
        }}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
