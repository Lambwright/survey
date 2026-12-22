// Home screen: drop everything KPS sent, let the reader fill in the job, check it, create the survey.
import { useEffect, useRef, useState } from 'react';
import { listJobs, putJob } from '../lib/db.js';
import { getToken, reviewer, isOffline } from '../lib/api.js';
import { PROVINCES, KPS_TYPES } from '../lib/model.js';
import { openZips, prepareFile, requestBody, jobFromIntake, sameSro, FIELD_LABELS, DOC_LABELS, MAX_FILES, MAX_MB } from '../lib/intake.js';
import { putOnServer } from './SyncUI.jsx';
import { Field } from './ui.jsx';

const OPTIONS = { customer: ['Walmart', "Sam's Club", 'Costco'], province: Object.keys(PROVINCES) };

function Preview({ doc }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!doc?.blob) { setUrl(''); return undefined; }
    const u = URL.createObjectURL(doc.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [doc]);
  if (!doc) return null;
  if (doc.kind === 'text') return <pre className="intake-view small">{doc.text}</pre>;
  if (!url) return null;
  return doc.type === 'application/pdf'
    ? <iframe className="intake-view" title={doc.name} src={url} />
    : <div className="intake-view"><img src={url} alt={doc.name} /></div>;
}

export default function Intake({ onActive }) {
  const [docs, setDocs] = useState([]);
  const [email, setEmail] = useState('');
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState('');
  const [errs, setErrs] = useState([]);
  const [result, setResult] = useState(null); // { read, docs, values, boxes, known }
  const [show, setShow] = useState(0);
  const input = useRef(null);
  const signedIn = !!getToken();
  const started = docs.length > 0 || !!email || errs.length > 0;

  // The home screen hides everything else once a request is started.
  useEffect(() => { onActive?.(result ? 'check' : started ? 'docs' : ''); }, [result, started, onActive]);
  const cancel = () => { setDocs([]); setEmail(''); setErrs([]); setResult(null); };
  // A file dropped beside the box would otherwise replace the app with that file.
  useEffect(() => {
    const stop = e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); };
    addEventListener('dragover', stop); addEventListener('drop', stop);
    return () => { removeEventListener('dragover', stop); removeEventListener('drop', stop); };
  }, []);

  if (!signedIn) return <div className="dropzone muted small">Sign in as reviewer to start a survey from KPS's documents. <a href="#/signin">Reviewer sign-in</a></div>;

  async function add(dropped) {
    const { files, errors: bad } = await openZips(dropped);
    const ready = [];
    for (const f of files) { try { ready.push(await prepareFile(f)); } catch (e) { bad.push(e.message); } }
    setDocs(cur => [...cur, ...ready.filter(d => !cur.some(c => c.name === d.name && c.size === d.size && c.text === d.text))]);
    setErrs(bad);
  }
  const mb = docs.reduce((n, d) => n + d.size, 0) / 1024 / 1024;
  const tooMuch = docs.length + (email.trim() ? 1 : 0) > MAX_FILES ? `That's more than ${MAX_FILES} documents. Remove some.`
    : mb > MAX_MB ? `${mb.toFixed(1)} MB is too much to read at once (limit ${MAX_MB} MB). Remove photo reports first.` : '';

  async function read() {
    setBusy('Claude is reading the documents. This can take a minute or two…'); setErrs([]);
    const all = email.trim() ? [...docs, { name: 'Pasted email', kind: 'text', size: 0, text: email.trim() }] : docs;
    try {
      const r = await reviewer.readRequest(await requestBody(all));
      const known = [...await listJobs(), ...await reviewer.list().then(x => x.surveys).catch(() => [])];
      setResult({
        read: r, docs: all, known,
        values: Object.fromEntries(FIELD_LABELS.map(([k]) => [k, r.fields[k]?.value || ''])),
        boxes: r.boxes.map((b, i) => ({ ...b, key: i })),
      });
      setShow(Math.max(0, r.documents.findIndex(d => d.kind === 'sro')));
    } catch (e) {
      setErrs([e.status === 401 ? 'You were signed out. Sign in again, then drop the documents again.' : isOffline(e) ? 'No connection. The reader needs the internet.' : e.message]);
    }
    setBusy('');
  }

  async function create() {
    setBusy('Creating the survey…');
    const job = jobFromIntake(result.values, result.boxes);
    await putJob(job);
    try { await putOnServer(job); } catch { /* stays on this device; "Put on server" on the Review tab retries */ }
    location.hash = `/job/${job.id}/job`;
  }

  if (!result) {
    return (
      <section className={`dropzone${over ? ' over' : ''}`}
        onDragOver={e => { e.preventDefault(); setOver(true); }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
        onDrop={e => { e.preventDefault(); setOver(false); if (!busy) add([...e.dataTransfer.files]); }}>
        <div><b>New survey</b> <span className="muted">· Drop everything KPS sent here, or a .zip of the email's attachments.</span></div>
        <div className="row gap wrap">
          <button disabled={!!busy} onClick={() => input.current.click()}>{docs.length ? 'Add files' : 'Choose files'}</button>
          <input ref={input} type="file" multiple hidden accept=".zip,.pdf,.png,.jpg,.jpeg,.xlsx,.xlsm,.txt" onChange={e => { add([...e.target.files]); e.target.value = ''; }} />
        </div>
        {!!docs.length && <ul className="intake-files">{docs.map(d => (
          <li key={d.name + d.size}><span className="clip">{d.name}</span><button className="ghost xs" disabled={!!busy} aria-label={`Remove ${d.name}`} onClick={() => setDocs(docs.filter(x => x !== d))}>×</button></li>
        ))}</ul>}
        {started && <>
          <Field label="Email text (optional)" wide><textarea rows={3} value={email} disabled={!!busy} placeholder="Paste the email if it says anything the documents don't" onChange={e => setEmail(e.target.value)} /></Field>
          <div className="row gap wrap">
            <button className="primary" disabled={!!busy || !!tooMuch || !(docs.length || email.trim())} onClick={read}>{busy ? 'Parsing…' : 'Parse with Claude'}</button>
            <button className="ghost" disabled={!!busy} onClick={cancel}>Cancel</button>
            <span className="muted small">You check everything before a survey is created.</span>
          </div>
        </>}
        {tooMuch && <div className="warn small">{tooMuch}</div>}
        {busy && <div className="small" role="status">{busy}</div>}
        {errs.map(e => <div key={e} className="err small" role="alert">{e}</div>)}
      </section>
    );
  }

  const { read: r, values, boxes } = result;
  const setValue = (k, v) => setResult({ ...result, values: { ...values, [k]: v } });
  const setBox = (key, patch) => setResult({ ...result, boxes: boxes.map(b => (b.key === key ? { ...b, ...patch } : b)) });
  const dup = sameSro(result.known, values.sro);
  const missing = [!values.sro.trim() && 'an SRO #', !values.province && 'a province (it sets the local deadline time)'].filter(Boolean);
  const hint = k => {
    const f = r.fields[k];
    if (!values[k]) return <span className="field-hint warn">Not found</span>;
    if (values[k] !== f.value) return <span className="field-hint">Changed by you</span>;
    return <span className={`field-hint${f.sure ? '' : ' warn'}`}>{f.sure ? '' : 'Check this: '}{f.source}</span>;
  };
  return (
    <section className="stack">
      <div className="row between wrap gap"><h2>Check the request</h2><button className="ghost" disabled={!!busy} onClick={() => { if (confirm('Throw away these details? The documents stay in the list.')) setResult(null); }}>Back</button></div>
      <div className="intake-check">
        <div className="stack">
          {dup && <div className="banner changes">There's already a survey for SRO {dup.sro}. <a href="#/" onClick={e => { e.preventDefault(); cancel(); }}>Cancel this one</a></div>}
          {!!r.issues.length && <div className="card"><h3>Sort out before creating</h3><ul className="intake-issues">{r.issues.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
          <div className="card"><h3>Job</h3><div className="grid">{FIELD_LABELS.map(([k, label]) => (
            <label key={k} className="field"><span className="field-label">{label}</span>
              {OPTIONS[k]
                ? <select value={values[k]} onChange={e => setValue(k, e.target.value)}><option value="">Choose…</option>{OPTIONS[k].map(o => <option key={o}>{o}</option>)}</select>
                : <input type={k === 'deadlineDate' ? 'date' : 'text'} value={values[k]} onChange={e => setValue(k, e.target.value)} />}
              {hint(k)}
            </label>
          ))}</div></div>
          <div className="card stack"><h3>Coolers and freezers to survey ({boxes.length})</h3>
            {!boxes.length && <div className="warn small">None found. Add them here or after creating the survey.</div>}
            {boxes.map(b => (
              <div key={b.key} className="intake-box">
                <div className="row gap wrap">
                  <input aria-label="Name" value={b.name} onChange={e => setBox(b.key, { name: e.target.value })} />
                  <select aria-label="KPS box type" value={b.kpsType} onChange={e => setBox(b.key, { kpsType: e.target.value })}><option value="">Type…</option>{KPS_TYPES.map(t => <option key={t}>{t}</option>)}</select>
                  <button className="ghost xs danger" aria-label={`Remove ${b.name}`} onClick={() => setResult({ ...result, boxes: boxes.filter(x => x !== b) })}>Remove</button>
                </div>
                <input aria-label="Notes for the installer" placeholder="Notes for the installer" value={b.notes} onChange={e => setBox(b.key, { notes: e.target.value })} />
                {b.source && <span className={`field-hint${b.sure ? '' : ' warn'}`}>{b.sure ? '' : 'Check this: '}{b.source}</span>}
              </div>
            ))}
            <div><button className="xs" onClick={() => setResult({ ...result, boxes: [...boxes, { key: Math.max(-1, ...boxes.map(b => b.key)) + 1, name: '', kpsType: '', notes: '', source: '', sure: true }] })}>+ Add one</button></div>
          </div>
          {!!missing.length && <div className="warn small">Needs {missing.join(' and ')}.</div>}
          <div className="row gap wrap"><button className="primary" disabled={!!busy || !!missing.length} onClick={create}>{busy || 'Create survey'}</button>
            <span className="muted small">The documents aren't kept in SURVEY, so keep the originals.</span></div>
        </div>
        <div className="intake-docs">
          <div className="row gap wrap">{result.docs.map((d, i) => (
            <button key={i} className={`xs${i === show ? ' primary' : ''}`} title={`${d.name}: ${r.documents[i]?.summary || ''}`} onClick={() => setShow(i)}>{i + 1}. {DOC_LABELS[r.documents[i]?.kind] || 'Other'}</button>
          ))}</div>
          <div className="small muted clip">{result.docs[show]?.name}</div>
          <Preview doc={result.docs[show]} />
        </div>
      </div>
    </section>
  );
}
