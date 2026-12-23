import { useState, useEffect } from 'react';
import { toDim, formatDim } from '../lib/dims.js';

export function Field({ label, children, hint, wide }) {
  return (
    <label className={`field${wide ? ' wide' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Text({ label, value, onChange, placeholder, wide, multiline, list }) {
  return (
    <Field label={label} wide={wide}>
      {multiline
        ? <textarea rows={4} value={value || ''} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
        : <input value={value || ''} placeholder={placeholder} list={list} onChange={e => onChange(e.target.value)} />}
    </Field>
  );
}

// Tape-style entry: type 75 1/2, 6' 3 1/2" or 208.42. Inches only. Shows what it was read as.
export function Dim({ label, value, onChange, placeholder = 'e.g. 75 1/2' }) {
  const [raw, setRaw] = useState(value?.raw ?? '');
  useEffect(() => { setRaw(value?.raw ?? ''); }, [value?.raw]);
  const shown = value?.v != null && formatDim(value.v) !== `${value.raw}"` && formatDim(value.v, { unit: false }) !== value.raw ? formatDim(value.v) : '';
  return (
    <Field label={label}>
      <div className={`dim${value?.error ? ' bad' : ''}${value?.v == null && !value?.error ? ' empty' : ''}`}>
        <input inputMode="decimal" value={raw} placeholder={placeholder}
          onChange={e => setRaw(e.target.value)}
          onBlur={() => { if (raw !== (value?.raw ?? '')) onChange(toDim(raw)); }} />
        <span className="dim-unit">in</span>
      </div>
      {value?.error ? <span className="field-hint err">{value.error}</span>
        : value?.note ? <span className="field-hint warn">{value.note}</span>
          : shown ? <span className="field-hint">= {shown}</span>
            : value?.v == null ? <span className="field-hint muted">NOT MEASURED</span> : null}
    </Field>
  );
}

export function YN({ label, value, onChange, yes = 'Y', no = 'N', unsure }) {
  return (
    <Field label={label}>
      <div className="seg">
        <button type="button" className={value === true ? 'on' : ''} onClick={() => onChange(value === true ? null : true)}>{yes}</button>
        <button type="button" className={value === false ? 'on' : ''} onClick={() => onChange(value === false ? null : false)}>{no}</button>
        {unsure && <button type="button" className={value === 'unsure' ? 'on' : ''} onClick={() => onChange(value === 'unsure' ? null : 'unsure')}>Not sure</button>}
      </div>
    </Field>
  );
}

export function Choice({ label, value, onChange, options }) {
  return (
    <Field label={label}>
      <div className="seg wrap">
        {options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return (
          <button type="button" key={v} className={value === v ? 'on' : ''} onClick={() => onChange(value === v ? '' : v)}>{l}</button>
        ); })}
      </div>
    </Field>
  );
}

export function Check({ label, value, onChange }) {
  return (
    <label className="check"><input type="checkbox" checked={!!value} onChange={e => onChange(e.target.checked)} /> {label}</label>
  );
}

export function Select({ label, value, onChange, options, placeholder = 'Choose…' }) {
  return (
    <Field label={label}>
      <select value={value || ''} onChange={e => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}
      </select>
    </Field>
  );
}

export const FINISHES = ['Metal', 'Galvanized', 'White painted metal', 'Stainless steel', 'FRP', 'Aluminum', 'Concrete', 'Quarry tile', 'Epoxy', 'Vinyl'];
export function FinishList() {
  return <datalist id="finishes">{FINISHES.map(f => <option key={f} value={f} />)}</datalist>;
}
