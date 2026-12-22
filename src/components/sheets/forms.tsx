/** Small forms that open beside a cell, and the condition fields they share with the side panels. */
import { useState } from 'react';
import { cellKey } from '../../lib/sheets/address';
import { CONDITIONS, conditionInputs, conditionProblem } from '../../lib/sheets/conditions';
import type { Condition, ConditionKind } from '../../lib/sheets/conditions';
import { setFilterColumn, sortBy } from '../../lib/sheets/dataActions';
import { filterChoices } from '../../lib/sheets/dataTools';
import { cleanLink, setLink, setNote } from '../../lib/sheets/formatting';
import type { Session } from '../../lib/sheets/session';

interface ConditionFieldsProps {
  value: Condition | null;
  onChange: (condition: Condition | null) => void;
  /** An extra first choice, for having no condition. */
  none?: string;
}

/** A condition with the boxes it needs. */
export function ConditionFields({ value, onChange, none }: ConditionFieldsProps) {
  const inputs = value ? conditionInputs(value.kind) : 0;
  return (
    <div className="ns-condition">
      <select
        className="ns-field" aria-label="Condition" value={value?.kind ?? ''}
        onChange={(event) => onChange(event.target.value ? { kind: event.target.value as ConditionKind, values: value?.values ?? [] } : null)}
      >
        {none ? <option value="">{none}</option> : null}
        {CONDITIONS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>
      {Array.from({ length: inputs }, (_, i) => (
        <input
          key={i} className="ns-field" aria-label={inputs === 2 ? (i ? 'Highest value' : 'Lowest value') : 'Value or formula'}
          placeholder={value!.kind === 'custom' ? '=A1>AVERAGE(A$1:A$10)' : inputs === 2 ? (i ? 'and' : 'from') : 'Value or formula'}
          value={value!.values[i] ?? ''}
          onChange={(event) => {
            const values = [value!.values[0] ?? '', value!.values[1] ?? ''];
            values[i] = event.target.value;
            onChange({ kind: value!.kind, values });
          }}
        />
      ))}
    </div>
  );
}

/** Keeps only the values a condition uses. */
export const trimCondition = ({ kind, values }: Condition): Condition => ({ kind, values: values.slice(0, conditionInputs(kind)).map((value) => value.trim()) });

export function LinkForm({ session, close }: { session: Session; close: () => void }) {
  const { row, col } = session.selection.active;
  const cell = session.sheet.cells.get(cellKey(row, col));
  const isFormula = cell?.f !== undefined;
  const [text, setText] = useState(() => session.textAt(row, col));
  const [link, setAddress] = useState(cell?.link ?? '');
  const [problem, setProblem] = useState(false);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const address = cleanLink(link);
        if (!address) {
          setProblem(true);
          return;
        }
        setLink(session, address, isFormula || text === session.textAt(row, col) && text !== '' ? undefined : text || link.trim());
        close();
      }}
    >
      {isFormula ? null : <label>Text <input className="ns-field" value={text} onChange={(event) => setText(event.target.value)} /></label>}
      <label>
        Link <input className="ns-field" autoFocus placeholder="example.com/page" value={link} aria-invalid={problem} onChange={(event) => { setAddress(event.target.value); setProblem(false); }} />
      </label>
      {problem ? <p role="alert" className="ns-form-problem">Type a web address, such as example.com.</p> : null}
      <div className="ns-form-buttons">
        <button type="button" className="ns-button" onClick={close}>Cancel</button>
        <button type="submit" className="ns-button ns-button-main">Apply</button>
      </div>
    </form>
  );
}

export function NoteForm({ session, close }: { session: Session; close: () => void }) {
  const { row, col } = session.selection.active;
  const old = session.sheet.cells.get(cellKey(row, col))?.note ?? '';
  const [text, setText] = useState(old);
  const save = (note: string): void => {
    setNote(session, note);
    close();
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save(text);
      }}
    >
      <label>
        Note
        <textarea
          className="ns-field" autoFocus rows={4} value={text} onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) save(text);
          }}
        />
      </label>
      <div className="ns-form-buttons">
        {old ? <button type="button" className="ns-button" onClick={() => save('')}>Delete</button> : null}
        <button type="button" className="ns-button" onClick={close}>Cancel</button>
        <button type="submit" className="ns-button ns-button-main">Save</button>
      </div>
    </form>
  );
}

const SHOWN_VALUES = 500;

/** What the funnel button of a filtered column opens. */
export function FilterForm({ session, col, close }: { session: Session; col: number; close: () => void }) {
  const filter = session.sheet.filter!;
  const old = filter.columns.find((column) => column.col === col);
  const [choices] = useState(() => filterChoices(session.engine, session.activeSheetId, filter, col));
  const [hidden, setHidden] = useState(() => new Set(old?.hidden));
  const [condition, setCondition] = useState<Condition | null>(old?.condition ?? null);
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const matching = choices.filter(({ shown }) => shown.toLowerCase().includes(query.trim().toLowerCase()));

  const setAll = (isShown: boolean): void => {
    const next = new Set(hidden);
    for (const { shown } of matching) {
      if (isShown) next.delete(shown);
      else next.add(shown);
    }
    setHidden(next);
  };
  const sort = (ascending: boolean): void => {
    sortBy(session, filter.range, [{ col, ascending }], true);
    close();
  };

  return (
    <form
      className="ns-filter"
      onSubmit={(event) => {
        event.preventDefault();
        const wrong = condition && conditionProblem(condition);
        if (wrong) {
          setProblem(wrong);
          return;
        }
        const values = [...hidden];
        setFilterColumn(session, col, values.length || condition ? { ...(values.length ? { hidden: values } : {}), ...(condition ? { condition: trimCondition(condition) } : {}) } : null);
        close();
      }}
    >
      <button type="button" className="ns-line-button" onClick={() => sort(true)}>Sort A to Z</button>
      <button type="button" className="ns-line-button" onClick={() => sort(false)}>Sort Z to A</button>
      <hr />
      <fieldset>
        <legend>Show rows where this column</legend>
        <ConditionFields value={condition} none="Has any value" onChange={(next) => { setCondition(next); setProblem(null); }} />
        {problem ? <p role="alert" className="ns-form-problem">{problem}</p> : null}
      </fieldset>
      <hr />
      <fieldset>
        <legend>Show these values</legend>
        <input className="ns-field" autoFocus placeholder="Search the values" aria-label="Search the values" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="ns-filter-all">
          <button type="button" onClick={() => setAll(true)}>Select all</button>
          <button type="button" onClick={() => setAll(false)}>Clear</button>
          <span>{matching.length > SHOWN_VALUES ? `First ${SHOWN_VALUES} of ${matching.length}` : ''}</span>
        </div>
        <div className="ns-filter-values">
          {matching.slice(0, SHOWN_VALUES).map(({ shown, count }) => (
            <label key={shown}>
              <input
                type="checkbox" checked={!hidden.has(shown)}
                onChange={(event) => {
                  const next = new Set(hidden);
                  if (event.target.checked) next.delete(shown);
                  else next.add(shown);
                  setHidden(next);
                }}
              />
              <span>{shown === '' ? '(Blanks)' : shown}</span>
              <small>{count}</small>
            </label>
          ))}
          {matching.length === 0 ? <p className="ns-hint">No value matches.</p> : null}
        </div>
      </fieldset>
      <div className="ns-form-buttons">
        <button type="button" className="ns-button" onClick={close}>Cancel</button>
        <button type="submit" className="ns-button ns-button-main">OK</button>
      </div>
    </form>
  );
}
