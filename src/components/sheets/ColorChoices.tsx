import { PALETTE } from './colors';

interface ColorChoicesProps {
  label: string;
  value: string | null;
  /** What choosing no colour is called; left out when a colour is needed. */
  none?: string;
  onChange: (color: string | null) => void;
}

/** The colour grid, with any other colour at the bottom. */
export default function ColorChoices({ label, value, none, onChange }: ColorChoicesProps) {
  return (
    <div className="ns-colors" role="group" aria-label={label}>
      {none ? <button type="button" className="ns-color-none" aria-pressed={value === null} onClick={() => onChange(null)}>{none}</button> : null}
      <div className="ns-choices">
        {PALETTE.flat().map(({ name, color }) => (
          <button key={name} type="button" aria-label={name} title={name} aria-pressed={value === color} style={{ background: color }} onClick={() => onChange(color)} />
        ))}
      </div>
      <label className="ns-color-other">
        Another colour
        <input type="color" value={value ?? '#000000'} onChange={(event) => onChange(event.target.value)} />
      </label>
    </div>
  );
}
