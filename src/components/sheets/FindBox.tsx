import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { cellKey } from '../../lib/sheets/address';
import { findAll, goToMatch, replaceMatches } from '../../lib/sheets/dataActions';
import { findPattern } from '../../lib/sheets/dataTools';
import type { FindOptions } from '../../lib/sheets/dataTools';
import type { Session } from '../../lib/sheets/session';

interface FindBoxProps {
  session: Session;
  withReplace: boolean;
  onReplace: () => void;
  onMove: () => void;
  onClose: () => void;
}

const OPTIONS: [key: 'matchCase' | 'entire' | 'regex' | 'formulas', label: string][] = [
  ['matchCase', 'Match case'], ['entire', 'Whole cell'], ['regex', 'Regular expression'], ['formulas', 'Look in formulas'],
];

/** Find, and find and replace, in a corner of the grid. */
export default function FindBox({ session, withReplace, onReplace, onMove, onClose }: FindBoxProps) {
  const [options, setOptions] = useState<FindOptions>({ text: '', matchCase: false, entire: false, regex: false, formulas: false });
  const [everywhere, setEverywhere] = useState(false);
  const [replacement, setReplacement] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { activeSheetId, changes } = session;
  const { active } = session.selection;

  const matches = useMemo(() => findAll(session, options, everywhere, null), [session, options, everywhere, activeSheetId, changes]);

  useEffect(() => {
    session.setView({ found: matches.length ? new Set(matches.filter((match) => match.sheetId === activeSheetId).map(({ row, col }) => cellKey(row, col))) : null });
  }, [session, matches, activeSheetId]);
  useEffect(() => () => session.setView({ found: null }), [session]);
  useEffect(() => inputRef.current?.select(), [withReplace]);

  const at = matches.findIndex((match) => match.sheetId === activeSheetId && match.row === active.row && match.col === active.col);
  const isWrong = options.text !== '' && findPattern(options) === null;

  const go = (step: 1 | -1): void => {
    if (!matches.length) return;
    let next = at + step;
    if (at < 0) {
      // From the active cell onwards, in reading order.
      const after = matches.findIndex((match) => match.sheetId === activeSheetId && (match.row > active.row || (match.row === active.row && match.col > active.col)));
      next = step > 0 ? Math.max(0, after) : after - 1;
    }
    goToMatch(session, matches[(next + matches.length) % matches.length]);
    onMove();
  };
  const replaceAll = (): void => {
    const count = replaceMatches(session, matches, options, replacement);
    setDone(count ? `Changed ${count} ${count === 1 ? 'cell' : 'cells'}.` : 'Nothing to change. Results of formulas cannot be replaced.');
  };
  const replaceOne = (): void => {
    if (at >= 0) replaceMatches(session, [matches[at]], options, replacement);
    go(1);
  };
  const change = (changes: Partial<FindOptions>): void => {
    setOptions({ ...options, ...changes });
    setDone(null);
  };

  const status = isWrong ? 'Not a valid expression' : done ?? (options.text ? (matches.length ? `${at >= 0 ? `${at + 1} of ` : ''}${matches.length}` : 'None found') : '');
  return (
    <form
      className="ns-find" role="search" aria-label="Find in the spreadsheet"
      onSubmit={(event) => { event.preventDefault(); go(1); }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
        else if (event.key === 'Enter' && event.shiftKey) {
          event.preventDefault();
          go(-1);
        }
      }}
    >
      <div className="ns-row">
        <input ref={inputRef} className="ns-field" autoFocus placeholder="Find" aria-label="Find" spellCheck={false} value={options.text} onChange={(event) => change({ text: event.target.value })} />
        <span role="status">{status}</span>
        <button type="button" className="ns-icon" aria-label="Previous match" title="Previous match (Shift+Enter)" disabled={!matches.length} onClick={() => go(-1)}><ChevronUp aria-hidden="true" size={16} /></button>
        <button type="submit" className="ns-icon" aria-label="Next match" title="Next match (Enter)" disabled={!matches.length}><ChevronDown aria-hidden="true" size={16} /></button>
        <button type="button" className="ns-icon" aria-label="Close" onClick={onClose}><X aria-hidden="true" size={16} /></button>
      </div>
      {withReplace ? (
        <>
          <div className="ns-row">
            <input className="ns-field" placeholder="Replace with" aria-label="Replace with" spellCheck={false} value={replacement} onChange={(event) => setReplacement(event.target.value)} />
            <button type="button" className="ns-button" disabled={!matches.length} onClick={replaceOne}>Replace</button>
            <button type="button" className="ns-button" disabled={!matches.length} onClick={replaceAll}>All</button>
          </div>
          <div className="ns-find-options">
            {OPTIONS.map(([key, label]) => <label key={key}><input type="checkbox" checked={options[key]} onChange={(event) => change({ [key]: event.target.checked })} /> {label}</label>)}
            <label><input type="checkbox" checked={everywhere} onChange={(event) => setEverywhere(event.target.checked)} /> All sheets</label>
          </div>
        </>
      ) : <button type="button" className="ns-line-button" onClick={onReplace}>Replace and more options</button>}
    </form>
  );
}
