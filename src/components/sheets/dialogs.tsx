/** The dialogs the menus open. */
import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { colName, rangeName } from '../../lib/sheets/address';
import { dataRange, dropDuplicates, rangesFromText, sortBy, splitSelection } from '../../lib/sheets/dataActions';
import { chartPlace } from '../../lib/sheets/chartActions';
import { hasHeadings } from '../../lib/sheets/dataTools';
import type { SortKey } from '../../lib/sheets/dataTools';
import { displayText } from '../../lib/sheets/display';
import { activeStyle, applyStyle } from '../../lib/sheets/formatting';
import { functions, signature } from '../../lib/sheets/functions';
import { lastRange } from '../../lib/sheets/selection';
import type { Session } from '../../lib/sheets/session';
import type { App, DialogName } from './actions';
import Dialog from './Dialog';
import { listFiles } from './fileStore';
import type { FileInfo } from './fileStore';
import ShortcutList from './ShortcutList';
import { importAsSheet, importAsWorkbook, importOverSheet, printCells, readImport } from './transfer';
import type { ImportFile } from './transfer';

interface DialogProps {
  app: App;
  onClose: () => void;
}

/** What a column is called in a list of choices. */
const columnLabel = (session: Session, col: number, row: number, headings: boolean): string => {
  const text = headings ? session.shownAt(row, col).trim() : '';
  return text ? `${text} (column ${colName(col)})` : `Column ${colName(col)}`;
};

function FunctionList({ app, onClose }: DialogProps) {
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLowerCase();
  const all = [...functions.values()].filter(({ name, description, category }) => `${name} ${description} ${category}`.toLowerCase().includes(wanted));
  all.sort((a, b) => Number(!a.name.toLowerCase().startsWith(wanted)) - Number(!b.name.toLowerCase().startsWith(wanted)) || a.name.localeCompare(b.name));
  return (
    <Dialog title="Functions" onClose={onClose} onSubmit={() => false} wide>
      <input className="ns-field" placeholder="Search by name or by what it does" aria-label="Search the functions" data-autofocus value={query} onChange={(event) => setQuery(event.target.value)} />
      <p className="ns-hint" role="status">{all.length === 0 ? 'No function matches.' : `${all.length} functions. Choose one to start a formula in the active cell.`}</p>
      <ul className="ns-functions">
        {all.map((definition) => (
          <li key={definition.name}>
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.closest('dialog')!.close();
                app.session.beginEdit(`=${definition.name}(`);
                requestAnimationFrame(app.focusCell);
              }}
            >
              <strong>{signature(definition)}</strong>
              <span>{definition.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

const when = (time: number): string =>
  new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

function MyFiles({ app, onClose }: DialogProps) {
  const [list, setList] = useState<FileInfo[] | null>(null);
  const [problem, setProblem] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const files = app.files!;
  const refresh = (): void => void files.save().then(listFiles).then(setList, () => setProblem(true));
  useEffect(refresh, [files]);

  return (
    <Dialog
      title="My sheets" onClose={onClose} wide
      actions={<button type="submit" className="ns-button ns-button-main"><Plus aria-hidden="true" size={16} /> New spreadsheet</button>}
      onSubmit={() => void files.create()}
    >
      <p className="ns-hint">Saved in this browser, on this device only. Clearing browsing data deletes them.</p>
      {problem ? <p role="alert">This browser did not let the page read its saved spreadsheets. Private windows often do this.</p> : null}
      {list?.length === 0 ? <p>Nothing is saved yet. A spreadsheet is saved as soon as you type in it.</p> : null}
      <ul className="ns-files">
        {list?.map((file) => (
          <li key={file.id}>
            {removing === file.id ? (
              <>
                <span>Delete “{file.title}”? This cannot be undone.</span>
                <button type="button" className="ns-button ns-button-danger" autoFocus onClick={() => { setRemoving(null); void files.remove(file.id).then(refresh); }}>Delete</button>
                <button type="button" className="ns-button" onClick={() => setRemoving(null)}>Keep</button>
              </>
            ) : (
              <>
                <button
                  type="button" className="ns-file"
                  onClick={(event) => {
                    event.currentTarget.closest('dialog')!.close();
                    void files.open(file.id);
                  }}
                >
                  <strong>{file.title}</strong>
                  <span>{file.id === files.id ? 'Open now' : `Changed ${when(file.updated)}`}</span>
                </button>
                <button type="button" className="ns-icon" aria-label={`Delete ${file.title}`} title="Delete" onClick={() => setRemoving(file.id)}><Trash2 aria-hidden="true" size={16} /></button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

function ImportDialog({ app, onClose }: DialogProps) {
  const { session } = app;
  const files = app.files!;
  const [file, setFile] = useState<ImportFile | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [where, setWhere] = useState<'sheet' | 'replace' | 'new'>('sheet');
  const [convert, setConvert] = useState(true);

  const read = (chosen: File | undefined): void => {
    if (!chosen) return;
    setFile(null);
    setProblem(null);
    readImport(chosen).then(setFile, (error: Error) => setProblem(error.message));
  };

  return (
    <Dialog
      title="Import a file" onClose={onClose}
      actions={<button type="submit" className="ns-button ns-button-main" disabled={!file}>Import</button>}
      onSubmit={() => {
        if (!file) return false;
        if (where === 'new') void files.create(importAsWorkbook(file, convert)).then(() => files.session?.setTitle(file.name));
        else if (where === 'replace') importOverSheet(session, file, convert);
        else importAsSheet(session, file, convert);
        return true;
      }}
    >
      <label
        className="ns-drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          read(event.dataTransfer.files[0]);
        }}
      >
        Choose a CSV or TSV file, or drop one here
        <input type="file" accept=".csv,.tsv,.tab,.txt,text/csv,text/tab-separated-values,text/plain" data-autofocus onChange={(event) => read(event.target.files?.[0])} />
      </label>
      {problem ? <p role="alert" className="ns-form-problem">{problem}</p> : null}
      {file ? (
        <>
          <p role="status">{file.name}: {file.rows.length.toLocaleString('en-US')} rows. It starts like this:</p>
          <div className="ns-preview">
            <table>
              <tbody>
                {file.rows.slice(0, 5).map((row, r) => <tr key={r}>{row.slice(0, 8).map((text, c) => <td key={c}>{text}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
          <fieldset>
            <legend>Put it</legend>
            {([['sheet', 'On a new sheet'], ['replace', `In place of “${session.sheet.name}”`], ['new', 'In a new spreadsheet']] as const).map(([value, label]) => (
              <label key={value}><input type="radio" name="where" checked={where === value} onChange={() => setWhere(value)} /> {label}</label>
            ))}
          </fieldset>
          <label><input type="checkbox" checked={convert} onChange={(event) => setConvert(event.target.checked)} /> Read numbers and dates as values, not as text</label>
        </>
      ) : null}
    </Dialog>
  );
}

function PrintDialog({ app, onClose }: DialogProps) {
  const { session } = app;
  const [scope, setScope] = useState<'sheet' | 'selection'>(session.hasMany ? 'selection' : 'sheet');
  const [landscape, setLandscape] = useState(false);
  const [gridlines, setGridlines] = useState(true);
  const [headings, setHeadings] = useState(false);
  const used = session.engine.usedSize(session.activeSheetId);
  // Far enough to take in every chart.
  const { shape, sheet } = session;
  const ends = sheet.charts.map((chart) => {
    const { x, y } = chartPlace(session, chart);
    return { row: shape.rows.at(y + chart.height) + 1, col: shape.cols.at(x + chart.width) + 1 };
  });
  const rows = Math.max(used.rows, ...ends.map(({ row }) => row));
  const cols = Math.max(used.cols, ...ends.map(({ col }) => col));
  return (
    <Dialog
      title="Print or save as PDF" onClose={onClose}
      actions={<button type="submit" className="ns-button ns-button-main" data-autofocus>Continue</button>}
      onSubmit={() => {
        const whole = { r1: 0, c1: 0, r2: Math.max(0, rows - 1), c2: Math.max(0, cols - 1) };
        const chosen = lastRange(session.selection);
        printCells(session, { range: scope === 'sheet' ? whole : { ...chosen, r2: Math.min(chosen.r2, Math.max(whole.r2, chosen.r1)), c2: Math.min(chosen.c2, Math.max(whole.c2, chosen.c1)) }, landscape, gridlines, headings });
      }}
    >
      <p className="ns-hint">In the window that opens next, choose “Save as PDF” as the printer to make a PDF. Wide tables are made smaller to fit.</p>
      <fieldset>
        <legend>Print</legend>
        <label><input type="radio" name="scope" checked={scope === 'sheet'} onChange={() => setScope('sheet')} /> This sheet</label>
        <label><input type="radio" name="scope" checked={scope === 'selection'} onChange={() => setScope('selection')} /> The selected cells</label>
      </fieldset>
      <fieldset>
        <legend>Page</legend>
        <label><input type="radio" name="page" checked={!landscape} onChange={() => setLandscape(false)} /> Upright</label>
        <label><input type="radio" name="page" checked={landscape} onChange={() => setLandscape(true)} /> Sideways</label>
      </fieldset>
      <label><input type="checkbox" checked={gridlines} onChange={(event) => setGridlines(event.target.checked)} /> Grid lines</label>
      <label><input type="checkbox" checked={headings} onChange={(event) => setHeadings(event.target.checked)} /> Row numbers and column letters</label>
    </Dialog>
  );
}

function SortDialog({ app, onClose }: DialogProps) {
  const { session } = app;
  const [start] = useState(() => dataRange(session));
  const [text, setText] = useState(() => rangeName(start));
  const [headings, setHeadings] = useState(() => hasHeadings(session.engine, session.activeSheetId, start));
  const [keys, setKeys] = useState<SortKey[]>(() => [{ col: Math.max(start.c1, Math.min(start.c2, session.selection.active.col)), ascending: true }]);
  const found = rangesFromText(session, text);
  const range = found?.length === 1 ? found[0] : null;
  const cols = range ? Array.from({ length: range.c2 - range.c1 + 1 }, (_, i) => range.c1 + i) : [];
  const change = (index: number, changes: Partial<SortKey>): void => setKeys(keys.map((key, i) => (i === index ? { ...key, ...changes } : key)));
  const usable = keys.filter((key) => cols.includes(key.col));

  return (
    <Dialog
      title="Sort a range" onClose={onClose}
      actions={<button type="submit" className="ns-button ns-button-main" disabled={!range || usable.length === 0}>Sort</button>}
      onSubmit={() => {
        if (!range) return false;
        sortBy(session, range, usable, headings);
        return true;
      }}
    >
      <label className="ns-row">Range <input className="ns-field" value={text} aria-invalid={!range} onChange={(event) => setText(event.target.value)} /></label>
      <label><input type="checkbox" checked={headings} onChange={(event) => setHeadings(event.target.checked)} /> The first row holds headings</label>
      {range ? keys.map((key, index) => (
        <div key={index} className="ns-row">
          <span>{index ? 'then by' : 'Sort by'}</span>
          <select className="ns-field" aria-label={`Column ${index + 1} to sort by`} data-autofocus={index === 0 || undefined} value={cols.includes(key.col) ? key.col : ''} onChange={(event) => change(index, { col: Number(event.target.value) })}>
            {cols.map((col) => <option key={col} value={col}>{columnLabel(session, col, range.r1, headings)}</option>)}
          </select>
          <select className="ns-field" aria-label="Order" value={key.ascending ? 'up' : 'down'} onChange={(event) => change(index, { ascending: event.target.value === 'up' })}>
            <option value="up">A to Z, small to large</option>
            <option value="down">Z to A, large to small</option>
          </select>
          {keys.length > 1 ? <button type="button" className="ns-icon" aria-label="Remove this column" onClick={() => setKeys(keys.filter((_, i) => i !== index))}><Trash2 aria-hidden="true" size={16} /></button> : null}
        </div>
      )) : <p className="ns-form-problem">Type a range on this sheet, such as A1:C20.</p>}
      {range && keys.length < cols.length ? (
        <button type="button" className="ns-button" onClick={() => setKeys([...keys, { col: cols.find((col) => !keys.some((key) => key.col === col))!, ascending: true }])}>
          <Plus aria-hidden="true" size={16} /> Add another column
        </button>
      ) : null}
    </Dialog>
  );
}

function DuplicatesDialog({ app, onClose }: DialogProps) {
  const { session } = app;
  const [range] = useState(() => dataRange(session));
  const [headings, setHeadings] = useState(() => hasHeadings(session.engine, session.activeSheetId, range));
  const cols = Array.from({ length: range.c2 - range.c1 + 1 }, (_, i) => range.c1 + i);
  const [chosen, setChosen] = useState(cols);
  return (
    <Dialog
      title="Remove duplicates" onClose={onClose}
      actions={<button type="submit" className="ns-button ns-button-main" disabled={!chosen.length}>Remove duplicates</button>}
      onSubmit={() => dropDuplicates(session, range, chosen, headings)}
    >
      <p>In {rangeName(range)}, keeps the first of any rows that match in the columns ticked here, and removes the others.</p>
      <label><input type="checkbox" data-autofocus checked={headings} onChange={(event) => setHeadings(event.target.checked)} /> The first row holds headings</label>
      <fieldset className="ns-checklist">
        <legend>Compare</legend>
        {cols.map((col) => (
          <label key={col}>
            <input type="checkbox" checked={chosen.includes(col)} onChange={(event) => setChosen(event.target.checked ? [...chosen, col] : chosen.filter((other) => other !== col))} />{' '}
            {columnLabel(session, col, range.r1, headings)}
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}

const PATTERNS: [pattern: string, meaning: string][] = [
  ['0.00', 'Two decimal places'],
  ['#,##0', 'Whole numbers with commas'],
  ['0.00E+00', 'Scientific, three significant figures'],
  ['0.0%', 'Percent, one decimal place'],
  ['0.00" m/s"', 'Two decimal places and a unit'],
  ['0.00;[Red]-0.00', 'Negative numbers in red'],
  ['yyyy-mm-dd', 'Year, month, day'],
  ['mmm d, h:mm am/pm', 'Short date and time'],
  ['[h]:mm:ss', 'Hours that can go past 24'],
];

function NumberFormatDialog({ app, onClose }: DialogProps) {
  const { session } = app;
  const { row, col } = session.selection.active;
  const [pattern, setPattern] = useState(activeStyle(session).numberFormat ?? '0.00');
  const value = session.engine.value(session.activeSheetId, row, col);
  const example = typeof value === 'number' ? value : 1234.5678;
  return (
    <Dialog
      title="Custom number format" onClose={onClose}
      actions={<button type="submit" className="ns-button ns-button-main" disabled={!pattern.trim()}>Apply</button>}
      onSubmit={() => applyStyle(session, { numberFormat: pattern.trim() }, 'number format')}
    >
      <p className="ns-hint">A format changes how a number looks. The cell keeps every digit of its value, and formulas use the full value.</p>
      <label className="ns-row">Pattern <input className="ns-field" data-autofocus spellCheck={false} value={pattern} onChange={(event) => setPattern(event.target.value)} /></label>
      <p role="status">{displayText(example)} is shown as <strong>{displayText(example, pattern.trim() || undefined)}</strong></p>
      <ul className="ns-patterns">
        {PATTERNS.map(([code, meaning]) => (
          <li key={code}><button type="button" onClick={() => setPattern(code)}><code>{code}</code><span>{meaning}</span></button></li>
        ))}
      </ul>
      <p className="ns-hint">0 always shows a digit, # shows one only when needed, and text in quotes is shown as it is.</p>
    </Dialog>
  );
}

function SplitDialog({ app, onClose }: DialogProps) {
  const [separator, setSeparator] = useState('/');
  return (
    <Dialog
      title="Split text to columns" onClose={onClose}
      actions={<button type="submit" className="ns-button ns-button-main" disabled={!separator}>Split</button>}
      onSubmit={() => splitSelection(app.session, separator)}
    >
      <label className="ns-row">Split at <input className="ns-field" data-autofocus maxLength={20} value={separator} onChange={(event) => setSeparator(event.target.value)} /></label>
      <p className="ns-hint">The pieces go into the cells to the right, over anything already there.</p>
    </Dialog>
  );
}

function SavingDialog({ app, onClose }: DialogProps) {
  const { status } = app.files!;
  return (
    <Dialog title="Where your work is saved" onClose={onClose} actions={<button type="submit" className="ns-button ns-button-main" data-autofocus>OK</button>}>
      {status === 'failed' ? <p role="alert" className="ns-form-problem">This browser is not letting the page save. It may be out of space, or this may be a private window. Download what you need before you close the tab.</p> : null}
      <p>Every change is saved in this browser, on this device, as you make it. Nothing is sent anywhere.</p>
      <p>Your spreadsheets are deleted if you clear the browsing data for this site. Safari may also delete them if you do not use this page for about a week. They cannot be opened on another device.</p>
      <p>To keep a copy somewhere else, choose Download in the File menu.</p>
    </Dialog>
  );
}

const DIALOGS: Record<DialogName, (props: DialogProps) => React.ReactNode> = {
  shortcuts: ShortcutList, functions: FunctionList, files: MyFiles, import: ImportDialog, print: PrintDialog, sort: SortDialog,
  duplicates: DuplicatesDialog, numberFormat: NumberFormatDialog, split: SplitDialog, saving: SavingDialog,
};

export default function AppDialog({ name, app, onClose }: DialogProps & { name: DialogName }) {
  const Shown = DIALOGS[name];
  return <Shown app={app} onClose={onClose} />;
}
