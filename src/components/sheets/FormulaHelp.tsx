import { useLayoutEffect, useRef } from 'react';
import { signature } from '../../lib/sheets/functions';
import { callAt, checkBrackets, isFormula, paramIndex } from '../../lib/sheets/formulaAssist';
import type { Session } from '../../lib/sheets/session';

interface FormulaHelpProps {
  session: Session;
  /** The box over the cell; the panel sits under it. */
  anchor: () => Element | null;
}

const GAP = 4;

/** Function names to choose from, the argument being typed, and the result so far. */
export default function FormulaHelp({ session, anchor }: FormulaHelpProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const { edit } = session;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const { offsetWidth: width, offsetHeight: height } = root;
    const { visualViewport: view } = window;
    if (view && window.matchMedia('(pointer: coarse)').matches) {
      // Just above the on-screen keyboard, leaving the cells free to tap.
      root.style.left = `${GAP}px`;
      root.style.top = `${view.offsetTop + view.height - height - GAP}px`;
      return;
    }
    const from = anchor()?.getBoundingClientRect();
    if (!from) {
      // The cell is on another sheet: keep to the corner, clear of the cells being picked.
      root.style.left = `${window.innerWidth - width - 24}px`;
      root.style.top = `${window.innerHeight - height - 60}px`;
      return;
    }
    const below = from.bottom + GAP;
    root.style.left = `${Math.max(GAP, Math.min(from.left, window.innerWidth - width - GAP))}px`;
    root.style.top = `${below + height > window.innerHeight && from.top > height ? from.top - height - GAP : below}px`;
  });

  if (!edit || !isFormula(edit.text)) return null;
  const { suggestions, suggestionIndex } = edit;
  const call = suggestions ? null : callAt(edit.text, edit.end);
  const current = call ? paramIndex(call.def, call.argument) : -1;
  const brackets = checkBrackets(edit.text, edit.end);
  const extra = brackets.unmatched.some((at) => ')}'.includes(edit.text[at]));
  const result = suggestions || extra ? null : session.preview();
  // An error halfway through typing only means there is more to type.
  const preview = brackets.missing && result?.startsWith('#') ? null : result;
  if (!suggestions && !call && !preview && !extra) return null;

  return (
    // Pressing the mouse here must not take the caret out of the formula.
    <div ref={rootRef} className="ns-help" onPointerDown={(event) => event.preventDefault()}>
      {suggestions ? (
        <ul role="listbox" aria-label="Functions and names">
          {suggestions.items.map((item, index) => (
            <li
              key={`${item.kind}-${item.name}`}
              role="option"
              aria-selected={index === suggestionIndex}
              onClick={() => session.acceptSuggestion(index)}
            >
              <strong>{item.name}</strong>
              {index === suggestionIndex ? <span>{item.description}</span> : null}
            </li>
          ))}
          <li className="ns-help-hint" role="presentation">Tab to accept, ↑ ↓ to choose</li>
        </ul>
      ) : null}
      {call ? (
        <div className="ns-help-call">
          <p className="ns-help-signature">
            {call.def.name}(
            {call.def.params.map((param, index) => (
              <span key={param.name}>
                {index ? ', ' : ''}
                <span className={index === current ? 'ns-help-current' : undefined}>
                  {param.optional ? `[${param.name}]` : param.name}
                </span>
              </span>
            ))}
            {call.def.repeat ? ', …' : ''})
          </p>
          {current >= 0 ? (
            <p>
              <strong>{call.def.params[current].name}</strong>
              {call.def.params[current].optional ? ' (optional)' : ''}: {call.def.params[current].description}
            </p>
          ) : (
            <p>{call.def.params.length ? `Too many arguments. Use ${signature(call.def)}.` : call.def.description}</p>
          )}
          <p className="ns-help-example">Example: <code>{call.def.example}</code></p>
        </div>
      ) : null}
      {extra ? <p className="ns-help-warning">There is a closing bracket with no opening bracket.</p> : null}
      {preview !== null ? (
        <p className="ns-help-preview">
          <span>= {preview === '' ? '(empty)' : preview}</span>
          {brackets.missing ? <small>Enter adds the missing {brackets.missing}</small> : null}
        </p>
      ) : null}
    </div>
  );
}
