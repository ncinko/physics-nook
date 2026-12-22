/** The panels beside the grid: conditional formatting, input rules, alternating colours and names. */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowUp, Bold, Italic, Pencil, Plus, Strikethrough, Trash2, Underline, X } from 'lucide-react';
import { cellKey, rangeName } from '../../lib/sheets/address';
import { conditionProblem, describeCondition } from '../../lib/sheets/conditions';
import type { Condition } from '../../lib/sheets/conditions';
import { dataRange, rangesFromText, setRule } from '../../lib/sheets/dataActions';
import { setBanding, setFeature } from '../../lib/sheets/formatting';
import { lastRange } from '../../lib/sheets/selection';
import type { Session } from '../../lib/sheets/session';
import { fixedRange } from '../../lib/sheets/validation';
import type { ConditionalFormat, InputRule, ScalePoint } from '../../lib/sheets/workbook';
import type { App, PanelName } from './actions';
import ColorChoices from './ColorChoices';
import { ConditionFields, trimCondition } from './forms';

interface PanelProps {
  app: App;
}

const selectedText = (session: Session): string => session.selection.ranges.map(rangeName).join(', ');

function RangeField({ session, value, onChange, isWrong }: { session: Session; value: string; onChange: (text: string) => void; isWrong: boolean }) {
  return (
    <div className="ns-range-field">
      <label>Cells <input className="ns-field" value={value} spellCheck={false} aria-invalid={isWrong} onChange={(event) => onChange(event.target.value)} /></label>
      <button type="button" className="ns-button" onClick={() => onChange(selectedText(session))}>Use selection</button>
    </div>
  );
}

function ColorField({ label, value, none, onChange }: { label: string; value: string | null; none?: string; onChange: (color: string | null) => void }) {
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

// --- Conditional formatting ---------------------------------------------------------------

type SingleStyle = Extract<ConditionalFormat, { type: 'single' }>['style'];

const PRESETS: { name: string; style: SingleStyle }[] = [
  { name: 'Green', style: { fill: '#b7e1cd' } }, { name: 'Yellow', style: { fill: '#fce8b2' } }, { name: 'Red', style: { fill: '#f4c7c3' } },
  { name: 'Red text', style: { color: '#c5221f', bold: true } }, { name: 'Bold', style: { bold: true } },
];

const SCALES: { name: string; colors: [string, string] | [string, string, string] }[] = [
  { name: 'White to green', colors: ['#ffffff', '#57bb8a'] }, { name: 'White to red', colors: ['#ffffff', '#e67c73'] }, { name: 'White to blue', colors: ['#ffffff', '#6fa8dc'] },
  { name: 'Green, yellow, red', colors: ['#57bb8a', '#ffd666', '#e67c73'] }, { name: 'Blue, white, red', colors: ['#6fa8dc', '#ffffff', '#e67c73'] },
];

const scaleOf = (colors: readonly string[]): { min: ScalePoint; mid?: ScalePoint; max: ScalePoint } =>
  colors.length === 2
    ? { min: { at: 'min', color: colors[0] }, max: { at: 'max', color: colors[1] } }
    : { min: { at: 'min', color: colors[0] }, mid: { at: 'percentile', value: 50, color: colors[1] }, max: { at: 'max', color: colors[2] } };

const gradient = (format: { min: ScalePoint; mid?: ScalePoint; max: ScalePoint }): string =>
  `linear-gradient(to right, ${[format.min, format.mid, format.max].filter((point) => point !== undefined).map((point) => point.color).join(', ')})`;

const styleCss = ({ fill, color, bold, italic, underline, strike }: SingleStyle): React.CSSProperties => ({
  background: fill ?? '#ffffff', color: color ?? '#1f1f1f', fontWeight: bold ? 700 : undefined, fontStyle: italic ? 'italic' : undefined,
  textDecoration: [underline ? 'underline' : '', strike ? 'line-through' : ''].join(' ').trim() || undefined,
});

function ScaleField({ label, value, ends, onChange }: { label: string; value: ScalePoint; ends: 'min' | 'max' | null; onChange: (point: ScalePoint) => void }) {
  const needsValue = value.at === 'number' || value.at === 'percentile';
  return (
    <div className="ns-scale-field">
      <label>
        {label}
        <select className="ns-field" value={value.at} onChange={(event) => onChange({ ...value, at: event.target.value as ScalePoint['at'], value: value.value ?? 50 })}>
          {ends ? <option value={ends}>{ends === 'min' ? 'Smallest value' : 'Largest value'}</option> : null}
          <option value="number">Number</option>
          <option value="percentile">Percentile</option>
        </select>
      </label>
      {needsValue ? <input className="ns-field" type="number" step="any" aria-label={`${label}: value`} value={value.value ?? ''} onChange={(event) => onChange({ ...value, value: Number(event.target.value) })} /> : null}
      <input type="color" aria-label={`${label}: colour`} value={value.color} onChange={(event) => onChange({ ...value, color: event.target.value })} />
    </div>
  );
}

function FormatEditor({ session, old, onDone }: { session: Session; old: ConditionalFormat | null; onDone: () => void }) {
  const [text, setText] = useState(() => (old ? old.ranges.map(rangeName).join(', ') : rangeName(session.hasMany ? lastRange(session.selection) : dataRange(session))));
  const [type, setType] = useState(old?.type ?? 'single');
  const [condition, setCondition] = useState<Condition>(old?.type === 'single' ? old.condition : { kind: 'greater', values: [] });
  const [style, setStyle] = useState<SingleStyle>(old?.type === 'single' ? old.style : PRESETS[0].style);
  const [scale, setScale] = useState(old?.type === 'scale' ? { min: old.min, mid: old.mid, max: old.max } : scaleOf(SCALES[0].colors));
  const [problem, setProblem] = useState<string | null>(null);
  const ranges = rangesFromText(session, text);

  const save = (): void => {
    const wrong = !ranges ? 'Type cells on this sheet, such as B2:B20.' : type === 'single' ? conditionProblem(condition) : null;
    if (wrong || !ranges) {
      setProblem(wrong);
      return;
    }
    const base = { id: old?.id ?? crypto.randomUUID(), ranges };
    const format: ConditionalFormat = type === 'single' ? { ...base, type, condition: trimCondition(condition), style } : { ...base, type, ...scale };
    const { formats } = session.sheet;
    if (setFeature(session, 'conditional formatting', { formats: old ? formats.map((other) => (other.id === old.id ? format : other)) : [format, ...formats] })) onDone();
  };
  const mark = (key: 'bold' | 'italic' | 'underline' | 'strike', Icon: typeof Bold, label: string): ReactNode => (
    <button type="button" className="ns-tool" aria-label={label} title={label} aria-pressed={style[key] === true} onClick={() => setStyle({ ...style, [key]: style[key] ? undefined : true })}><Icon aria-hidden="true" size={16} /></button>
  );

  return (
    <form onSubmit={(event) => { event.preventDefault(); save(); }}>
      <div className="ns-switch" role="group" aria-label="Kind of rule">
        <button type="button" aria-pressed={type === 'single'} onClick={() => setType('single')}>Single colour</button>
        <button type="button" aria-pressed={type === 'scale'} onClick={() => setType('scale')}>Colour scale</button>
      </div>
      <RangeField session={session} value={text} isWrong={!ranges} onChange={(next) => { setText(next); setProblem(null); }} />
      {type === 'single' ? (
        <>
          <fieldset>
            <legend>Format cells if</legend>
            <ConditionFields value={condition} onChange={(next) => { setCondition(next!); setProblem(null); }} />
            {condition.kind === 'custom' ? <p className="ns-hint">Write the formula for the first cell of the range. For the other cells its references move, as in a copy.</p> : null}
          </fieldset>
          <fieldset>
            <legend>Show them as</legend>
            <div className="ns-presets">
              {PRESETS.map((preset) => <button key={preset.name} type="button" style={styleCss(preset.style)} onClick={() => setStyle(preset.style)}>{preset.name}</button>)}
            </div>
            <div className="ns-row">
              {mark('bold', Bold, 'Bold')}{mark('italic', Italic, 'Italic')}{mark('underline', Underline, 'Underline')}{mark('strike', Strikethrough, 'Strikethrough')}
              <span className="ns-sample" style={styleCss(style)}>123.45</span>
            </div>
            <ColorField label="Text colour" value={style.color ?? null} none="Unchanged" onChange={(color) => setStyle({ ...style, color: color ?? undefined })} />
            <ColorField label="Fill colour" value={style.fill ?? null} none="Unchanged" onChange={(fill) => setStyle({ ...style, fill: fill ?? undefined })} />
          </fieldset>
        </>
      ) : (
        <>
          <div className="ns-presets">
            {SCALES.map(({ name, colors }) => <button key={name} type="button" title={name} aria-label={name} style={{ background: gradient(scaleOf(colors)) }} onClick={() => setScale(scaleOf(colors))} />)}
          </div>
          <ScaleField label="Low" ends="min" value={scale.min} onChange={(min) => setScale({ ...scale, min })} />
          {scale.mid ? <ScaleField label="Middle" ends={null} value={scale.mid} onChange={(mid) => setScale({ ...scale, mid })} /> : null}
          <ScaleField label="High" ends="max" value={scale.max} onChange={(max) => setScale({ ...scale, max })} />
          <label><input type="checkbox" checked={scale.mid !== undefined} onChange={(event) => setScale({ ...scale, mid: event.target.checked ? { at: 'percentile', value: 50, color: '#ffd666' } : undefined })} /> Middle colour</label>
        </>
      )}
      {problem ? <p role="alert" className="ns-form-problem">{problem}</p> : null}
      <div className="ns-form-buttons">
        <button type="button" className="ns-button" onClick={onDone}>Cancel</button>
        <button type="submit" className="ns-button ns-button-main">Done</button>
      </div>
    </form>
  );
}

function ConditionalPanel({ app }: PanelProps) {
  const { session } = app;
  const { formats } = session.sheet;
  const [editing, setEditing] = useState<ConditionalFormat | 'new' | null>(formats.length ? null : 'new');
  if (editing) return <FormatEditor key={session.activeSheetId} session={session} old={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />;
  const change = (next: readonly ConditionalFormat[]): void => void setFeature(session, 'conditional formatting', { formats: next });
  return (
    <>
      {formats.length ? <p className="ns-hint">Where two rules apply to a cell, the higher one wins.</p> : <p>This sheet has no conditional formatting.</p>}
      <ul className="ns-rules">
        {formats.map((format, index) => {
          const name = format.type === 'single' ? describeCondition(format.condition) : 'Colour scale';
          return (
            <li key={format.id}>
              <span className="ns-sample" style={format.type === 'single' ? styleCss(format.style) : { background: gradient(format) }}>{format.type === 'single' ? '123' : ''}</span>
              <span><strong>{name}</strong>{format.ranges.map(rangeName).join(', ')}</span>
              {index ? <button type="button" className="ns-icon" aria-label={`Move up: ${name}`} title="Move up" onClick={() => change([...formats.slice(0, index - 1), format, formats[index - 1], ...formats.slice(index + 1)])}><ArrowUp aria-hidden="true" size={15} /></button> : null}
              <button type="button" className="ns-icon" aria-label={`Edit: ${name}`} title="Edit" onClick={() => setEditing(format)}><Pencil aria-hidden="true" size={15} /></button>
              <button type="button" className="ns-icon" aria-label={`Delete: ${name}`} title="Delete" onClick={() => change(formats.filter((other) => other !== format))}><Trash2 aria-hidden="true" size={15} /></button>
            </li>
          );
        })}
      </ul>
      <button type="button" className="ns-button" onClick={() => setEditing('new')}><Plus aria-hidden="true" size={16} /> Add a rule</button>
    </>
  );
}

// --- Input rules ------------------------------------------------------------------------------

function RulesPanel({ app }: PanelProps) {
  const { session } = app;
  const { row, col } = session.selection.active;
  const old = session.sheet.cells.get(cellKey(row, col))?.rule ?? null;
  const [text, setText] = useState(() => selectedText(session));
  const [type, setType] = useState<InputRule['type']>(old?.type ?? 'list');
  const [options, setOptions] = useState(old?.type === 'list' ? old.options.join('\n') : '');
  const [source, setSource] = useState(old?.type === 'range' ? old.source.slice(1) : '');
  const [condition, setCondition] = useState<Condition>(old?.type === 'condition' ? old.condition : { kind: 'between', values: [] });
  const [strict, setStrict] = useState(old?.strict ?? true);
  const [help, setHelp] = useState(old?.help ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const ranges = rangesFromText(session, text);

  const apply = (rule: InputRule | null): void => {
    if (!ranges) {
      setProblem('Type cells on this sheet, such as B2:B20.');
      return;
    }
    session.transact('data validation', () => ranges.forEach((range) => setRule(session, range, rule)));
    setProblem(null);
  };
  const save = (): void => {
    const more = { strict, ...(help.trim() ? { help: help.trim() } : {}) };
    if (type === 'checkbox') apply({ type, strict: true });
    else if (type === 'list') {
      const lines = [...new Set(options.split(/\n/).map((line) => line.trim()).filter(Boolean))];
      if (lines.length) apply({ type, options: lines, ...more });
      else setProblem('Type at least one choice.');
    } else if (type === 'range') {
      const cells = fixedRange(source.trim().replace(/^=/, ''));
      if (cells) apply({ type, source: `=${cells}`, ...more });
      else setProblem('Type the cells that hold the choices, such as D1:D5.');
    } else {
      const wrong = conditionProblem(condition);
      if (wrong) setProblem(wrong);
      else apply({ type, condition: trimCondition(condition), ...more });
    }
  };

  return (
    <form onSubmit={(event) => { event.preventDefault(); save(); }}>
      <p className="ns-hint">Limits what can be typed in a cell, so that slips are caught early.</p>
      <RangeField session={session} value={text} isWrong={!ranges} onChange={setText} />
      <label>
        Allow
        <select className="ns-field" value={type} onChange={(event) => { setType(event.target.value as InputRule['type']); setProblem(null); }}>
          <option value="list">A choice from a list</option>
          <option value="range">A choice from other cells</option>
          <option value="condition">Values that meet a condition</option>
          <option value="checkbox">A checkbox</option>
        </select>
      </label>
      {type === 'list' ? <label>Choices, one on each line <textarea className="ns-field" rows={5} value={options} onChange={(event) => setOptions(event.target.value)} /></label> : null}
      {type === 'range' ? <label>Cells with the choices <input className="ns-field" placeholder="D1:D5" value={source} onChange={(event) => setSource(event.target.value)} /></label> : null}
      {type === 'condition' ? <ConditionFields value={condition} onChange={(next) => setCondition(next!)} /> : null}
      {type === 'checkbox' ? <p className="ns-hint">A ticked box counts as TRUE in formulas, and an empty one as FALSE.</p> : (
        <>
          <fieldset>
            <legend>If a value is not allowed</legend>
            <label><input type="radio" name="strict" checked={strict} onChange={() => setStrict(true)} /> Refuse it</label>
            <label><input type="radio" name="strict" checked={!strict} onChange={() => setStrict(false)} /> Keep it and mark the cell</label>
          </fieldset>
          <label>Message to show (optional) <input className="ns-field" maxLength={200} value={help} onChange={(event) => setHelp(event.target.value)} /></label>
        </>
      )}
      {problem ? <p role="alert" className="ns-form-problem">{problem}</p> : null}
      <div className="ns-form-buttons">
        <button type="button" className="ns-button" onClick={() => apply(null)}>Remove rule</button>
        <button type="submit" className="ns-button ns-button-main">Apply</button>
      </div>
    </form>
  );
}

// --- Alternating colours -------------------------------------------------------------------------

const BANDS: { name: string; header: string; second: string }[] = [
  { name: 'Grey', header: '#bdbdbd', second: '#f3f3f3' }, { name: 'Blue', header: '#5b95f9', second: '#e8f0fe' }, { name: 'Green', header: '#63d297', second: '#e7f9ef' },
  { name: 'Teal', header: '#4dd0e1', second: '#e0f7fa' }, { name: 'Yellow', header: '#f7cb4d', second: '#fef8e3' }, { name: 'Orange', header: '#f46524', second: '#ffe6dd' },
  { name: 'Purple', header: '#8989eb', second: '#e8e7fc' }, { name: 'Brown', header: '#cca677', second: '#f8f2eb' },
];

function BandingPanel({ app }: PanelProps) {
  const { session } = app;
  const { row, col } = session.selection.active;
  const old = session.sheet.banding.find(({ range }) => row >= range.r1 && row <= range.r2 && col >= range.c1 && col <= range.c2);
  const [text, setText] = useState(() => rangeName(old?.range ?? dataRange(session)));
  const [header, setHeader] = useState(old ? old.header !== null : true);
  const ranges = rangesFromText(session, text);
  const range = ranges?.length === 1 ? ranges[0] : null;
  return (
    <>
      <RangeField session={session} value={text} isWrong={!range} onChange={setText} />
      {range ? null : <p role="alert" className="ns-form-problem">Type one block of cells, such as A1:D20.</p>}
      <label><input type="checkbox" checked={header} onChange={(event) => setHeader(event.target.checked)} /> Colour the first row as headings</label>
      <div className="ns-bands">
        {BANDS.map((band) => (
          <button
            key={band.name} type="button" aria-label={band.name} title={band.name} disabled={!range}
            onClick={() => range && setBanding(session, range, { header: header ? band.header : null, first: '#ffffff', second: band.second })}
          >
            {[header ? band.header : '#ffffff', '#ffffff', band.second, '#ffffff', band.second].map((color, i) => <i key={i} style={{ background: color }} />)}
          </button>
        ))}
      </div>
      <button type="button" className="ns-button" disabled={!range} onClick={() => range && setBanding(session, range, null)}>Remove alternating colours</button>
    </>
  );
}

// --- Named ranges ----------------------------------------------------------------------------------

function NamesPanel({ app }: PanelProps) {
  const { session } = app;
  const { names, sheets } = session.workbook;
  const [name, setName] = useState('');
  return (
    <>
      <p className="ns-hint">A name can stand for its cells in any formula, as in =AVERAGE(times).</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (session.defineName(name.trim())) setName('');
        }}
      >
        <label>Name for {session.selection.ranges.length > 1 ? 'the last selected block' : rangeName(lastRange(session.selection))} <input className="ns-field" value={name} spellCheck={false} onChange={(event) => setName(event.target.value)} /></label>
        <div className="ns-form-buttons"><button type="submit" className="ns-button ns-button-main" disabled={!name.trim()}>Add name</button></div>
      </form>
      <ul className="ns-rules">
        {names.map((named) => (
          <li key={named.name}>
            <button type="button" onClick={() => session.visit(named.name)}>
              <strong>{named.name}</strong>
              {named.range ? `${sheets.find((sheet) => sheet.id === named.sheetId)?.name}, ${rangeName(named.range)}` : 'Its cells were deleted'}
            </button>
            <button type="button" className="ns-icon" aria-label={`Delete ${named.name}`} title="Delete" onClick={() => session.deleteName(named.name)}><Trash2 aria-hidden="true" size={15} /></button>
          </li>
        ))}
      </ul>
    </>
  );
}

const PANELS: Record<PanelName, { title: string; content: (props: PanelProps) => ReactNode }> = {
  conditional: { title: 'Conditional formatting', content: ConditionalPanel },
  rules: { title: 'Data validation', content: RulesPanel },
  banding: { title: 'Alternating colours', content: BandingPanel },
  names: { title: 'Named ranges', content: NamesPanel },
};

export default function SidePanel({ name, app, onClose }: PanelProps & { name: PanelName; onClose: () => void }) {
  const { title, content: Content } = PANELS[name];
  return (
    <aside
      className="ns-panel" aria-label={title}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" className="ns-icon" aria-label="Close" autoFocus onClick={onClose}><X aria-hidden="true" size={18} /></button>
      </header>
      <div className="ns-panel-body"><Content key={app.session.activeSheetId} app={app} /></div>
    </aside>
  );
}
