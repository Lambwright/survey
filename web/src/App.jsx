import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { listJobs, getJob, putJob, saveEdit, deleteJob, listPhotos, exportJob, importJob, storageInfo, requestPersist } from './lib/db.js';
import { getToken, reviewer, clearCreds } from './lib/api.js';
import { events, syncSoon, startBackgroundSync, sync } from './lib/appSync.js';
import { SignIn, InstallerEntry, SyncBar, ConflictBanner, ServerSurveys, LinksCard, putOnServer, submitAsInstaller, setStatusAsReviewer } from './components/SyncUI.jsx';
import { newJob, newBox, PROVINCES, boxTitle } from './lib/model.js';
import { runChecks, summarize } from './lib/checks.js';
import { deadlines, fmtTime, countdown } from './lib/deadline.js';
import BoxEditor, { Issues } from './components/BoxEditor.jsx';
import Intake from './components/Intake.jsx';
import Photos from './components/Photos.jsx';
import { Text, Select, Field } from './components/ui.jsx';

// Hash routes: #/  ·  #/job/<id>/<tab>[/<boxId>]  ·  #/i/<link token>  ·  #/signin
function useRoute() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { const f = () => setH(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const [, kind, id, tab, sub] = h.replace(/^#/, '').split('/');
  return { kind, id, tab: tab || 'job', sub };
}
const go = path => { location.hash = path; };

export default function App() {
  const r = useRoute();
  useEffect(() => { startBackgroundSync(); }, []);
  return (
    <div className="app">
      {r.kind === 'job' && r.id ? <JobView key={r.id} id={r.id} tab={r.tab} sub={r.sub} />
        : r.kind === 'i' && r.id ? <InstallerEntry token={r.id} />
          : r.kind === 'signin' ? <SignIn /> : <Home />}
    </div>
  );
}

const STATUS = { draft: 'Draft', submitted: 'Submitted for review', changes: 'Changes requested', approved: 'Approved' };

function Home() {
  const [jobs, setJobs] = useState(null);
  const [store, setStore] = useState(null);
  const [intake, setIntake] = useState(''); // '' | 'docs' (files dropped) | 'check' (parsed)
  const imp = useRef(null);
  const load = () => listJobs().then(j => setJobs(j.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))));
  useEffect(() => { load(); storageInfo().then(setStore); }, []);
  useEffect(() => { const f = () => load(); events.addEventListener('synced', f); return () => events.removeEventListener('synced', f); }, []);
  async function create() {
    const j = newJob(); j.boxes = [newBox(1)];
    await putJob(j);
    if (getToken()) { try { await putOnServer(j); } catch { /* stays on this device; can be put on the server later */ } }
    go(`/job/${j.id}/job`);
  }
  return (
    <>
      <header className="top"><div className="brand">SURVEY <span className="muted">· Einbau site surveys for KPS</span></div></header>
      <main className={intake === 'check' ? 'stack wide-main' : 'stack'}>
        <Intake onActive={setIntake} />
        {!intake && <><div className="small">
          <span className="muted">No documents?</span> <button className="xs" onClick={create}>Start a blank survey</button>
          <input ref={imp} type="file" accept=".json,application/json" hidden onChange={async e => { try { const id = await importJob(e.target.files[0]); go(`/job/${id}/job`); } catch (err) { alert(err.message); } e.target.value = ''; }} />
        </div>
        {jobs && !jobs.length && <p className="muted">No surveys on this device yet.</p>}
        {jobs?.map(j => (
          <a key={j.id} className="card job-row" href={`#/job/${j.id}/job`}>
            <div><b>SRO {j.sro || '—'}</b> · {j.customer} #{j.storeNo || '?'} {j.city}</div>
            <div className="muted small">{j.boxes.length} boxes · {STATUS[j.status]} · {j.installer || 'no installer'} · updated {(j.updatedAt || '').slice(0, 16).replace('T', ' ')}
              {' · '}{!j.sync?.mode ? 'this device only' : j.sync.conflict ? <span className="warn">changed on another device</span> : j.sync.error ? <span className="err">not synced</span> : j.sync.dirty ? 'waiting to send' : 'synced'}</div>
          </a>
        ))}
        {store && <p className="muted small">
          On this device: {store.usage != null ? `${(store.usage / 1e6).toFixed(0)} MB used of ${(store.quota / 1e9).toFixed(1)} GB` : 'unknown'} ·
          storage kept if the phone is low on space: <b>{String(store.persisted)}</b>{' '}
          {!store.persisted && <button className="xs" onClick={async () => { await requestPersist(); setStore(await storageInfo()); }}>Ask to keep it</button>}
        </p>}
        {jobs && <ServerSurveys localIds={new Set(jobs.map(j => j.id))} />}
        <p className="muted small">Surveys are saved on this device first and sent to the server when there's signal. Have a backup from "Export survey file"? <button className="ghost xs" onClick={() => imp.current.click()}>Restore it</button></p></>}
      </main>
    </>
  );
}

function JobView({ id, tab, sub }) {
  const [job, setJob] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [now, setNow] = useState(new Date());
  const saveT = useRef(null);

  const reloadPhotos = useCallback(() => listPhotos(id).then(setPhotos), [id]);
  useEffect(() => { getJob(id).then(setJob); reloadPhotos(); sync.syncJob(id); }, [id]);
  // After a sync: take the new sync state and status; take the whole survey only
  // if nothing is waiting to be saved from this screen.
  useEffect(() => {
    const f = async e => {
      if (e.detail.id !== id) return;
      const fresh = await getJob(id);
      if (!fresh) { go('/'); return; }
      setJob(cur => (saveT.current || !e.detail.pulled ? { ...cur, status: fresh.status, sync: fresh.sync } : fresh));
      reloadPhotos();
    };
    events.addEventListener('synced', f);
    return () => events.removeEventListener('synced', f);
  }, [id]);
  const photosChanged = useCallback(() => { reloadPhotos(); syncSoon(id); }, [id]);
  const reloadAll = useCallback(() => { getJob(id).then(setJob); reloadPhotos(); }, [id]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);

  const update = useCallback(next => {
    setJob(next);
    clearTimeout(saveT.current);
    saveT.current = setTimeout(() => { saveT.current = null; saveEdit(next).then(() => syncSoon(next.id)); }, 300);
  }, []);
  useEffect(() => () => clearTimeout(saveT.current), []);

  const checks = useMemo(() => (job ? runChecks(job, photos) : []), [job, photos]);
  const summary = useMemo(() => summarize(checks, job?.overrides), [checks, job?.overrides]);
  if (!job) return <main className="muted">Loading…</main>;

  const tz = PROVINCES[job.province] || 'America/Edmonton';
  const dl = deadlines(job.deadlineDate, job.bufferMin);
  const cd = dl && countdown(dl.submitBy, now);
  const box = job.boxes.find(b => b.id === sub);
  const tabs = [['job', 'Job'], ['boxes', 'Boxes'], ['photos', 'Photos'], ['checks', `Checks${summary.blocking.length ? ` (${summary.blocking.length})` : ''}`], ['review', 'Review & package']];

  return (
    <>
      <header className="top">
        <a href="#/" className="ghost">‹ Surveys</a>
        <div className="brand">SRO {job.sro || '—'} <span className="muted">· {job.customer} #{job.storeNo} {job.city}</span></div>
        {cd && <div className={`deadline ${cd.late ? 'late' : cd.ms < 2 * 3.6e6 ? 'soon' : ''}`} title={`KPS due ${fmtTime(dl.kps, 'America/Chicago')}`}>
          Submit by {fmtTime(dl.submitBy, tz)} · {cd.text}</div>}
      </header>
      <SyncBar job={job} photos={photos} signedIn={!!getToken()} />
      <nav className="tabs">{tabs.map(([k, t]) => <a key={k} href={`#/job/${id}/${k}`} className={tab === k ? 'on' : ''}>{t}</a>)}</nav>
      <main>
        <ConflictBanner job={job} onResolved={reloadAll} />
        {job.status !== 'draft' && <div className={`banner ${job.status}`}>{STATUS[job.status]}{job.status === 'changes' && job.fixList ? `: ${job.fixList}` : ''}</div>}
        {tab === 'job' && <JobTab job={job} update={update} tz={tz} dl={dl} />}
        {tab === 'boxes' && (box
          ? <><a href={`#/job/${id}/boxes`} className="ghost">‹ All boxes</a>
            <h2>{boxTitle(box)}</h2>
            <BoxEditor job={job} box={box} issues={checks}
              onChange={b => update({ ...job, boxes: job.boxes.map(x => (x.id === b.id ? b : x)) })}
              onDelete={() => { update({ ...job, boxes: job.boxes.filter(x => x.id !== box.id) }); go(`/job/${id}/boxes`); }} /></>
          : <BoxList job={job} update={update} checks={checks} photos={photos} />)}
        {tab === 'photos' && <Photos job={job} photos={photos} reload={photosChanged} />}
        {tab === 'checks' && <ChecksTab job={job} update={update} checks={checks} summary={summary} />}
        {tab === 'review' && <ReviewTab job={job} update={update} photos={photos} summary={summary} reload={reloadAll} />}
      </main>
    </>
  );
}

function JobTab({ job, update, tz, dl }) {
  const f = k => ({ value: job[k], onChange: v => update({ ...job, [k]: v }) });
  return (
    <div className="stack">
      <section className="card">
        <h3>Job</h3>
        <div className="grid">
          <Text label="SRO #" {...f('sro')} placeholder="S12345" />
          <Text label="KPS job ref." {...f('kpsRef')} placeholder="E000123456" />
          <Select label="Customer" {...f('customer')} options={['Walmart', "Sam's Club", 'Costco']} placeholder="Customer" />
          <Text label="Store #" {...f('storeNo')} />
          <Text label="City" {...f('city')} />
          <Select label="Province" {...f('province')} options={Object.keys(PROVINCES)} />
          <Text label="Store address" {...f('address')} wide />
          <Text label="Store contact (WM Tech)" {...f('storeContact')} />
          <Text label="Store contact phone" {...f('storeContactPhone')} />
          <Text label="KPS contact" {...f('kpsContact')} />
        </div>
      </section>
      <section className="card">
        <h3>Survey</h3>
        <div className="grid">
          <Text label="Installer" {...f('installer')} />
          <Text label="Installer phone" {...f('installerPhone')} />
          <Field label="Survey date"><input type="date" value={job.surveyDate} onChange={e => update({ ...job, surveyDate: e.target.value })} /></Field>
          <Field label="Package due to KPS (date)" hint="KPS closes 5 pm Central; we deliver by 3 pm Central.">
            <input type="date" value={job.deadlineDate} onChange={e => update({ ...job, deadlineDate: e.target.value })} /></Field>
          <Field label="Ben's review buffer (minutes)"><input type="number" min="0" step="15" value={job.bufferMin} onChange={e => update({ ...job, bufferMin: +e.target.value })} /></Field>
        </div>
        {dl && <p className="small">To KPS by <b>{fmtTime(dl.kps, 'America/Chicago')}</b>. Installer submits by <b>{fmtTime(dl.submitBy, tz)}</b> (store time).</p>}
      </section>
    </div>
  );
}

function BoxList({ job, update, checks, photos }) {
  return (
    <div className="stack">
      {job.boxes.map(b => {
        const n = checks.filter(c => c.boxId === b.id && c.level === 'block' && !job.overrides[c.id]).length;
        const conn = b.role === 'connecting' ? job.boxes.find(x => x.id === b.connectsTo) : null;
        return (
          <a key={b.id} className="card job-row" href={`#/job/${job.id}/boxes/${b.id}`}>
            <div className="row between"><b>{boxTitle(b)}</b><span className={`pill ${n ? 'bad' : 'ok'}`}>{n ? `${n} to do` : 'complete'}</span></div>
            <div className="muted small">{b.kpsType || 'type?'}{conn ? ` · connects to ${boxTitle(conn)}` : ''} · {b.openings.length} doors · {b.lineups.length} lineups · {photos.filter(p => p.boxId === b.id).length} photos</div>
          </a>
        );
      })}
      <button onClick={() => { const b = newBox(job.boxes.length + 1); update({ ...job, boxes: [...job.boxes, b] }); go(`/job/${job.id}/boxes/${b.id}`); }}>+ Box</button>
    </div>
  );
}

function ChecksTab({ job, update, checks, summary }) {
  const setOverride = (cid, reason) => update({ ...job, overrides: { ...job.overrides, [cid]: reason } });
  const link = c => (c.boxId && c.tab === 'box' ? `#/job/${job.id}/boxes/${c.boxId}` : `#/job/${job.id}/${c.tab || 'job'}`);
  const blocks = checks.filter(c => c.level === 'block');
  return (
    <div className="stack">
      <section className={`card ${summary.ok ? 'ok-card' : ''}`}>
        <h3>{summary.ok ? 'Ready to submit' : `${summary.blocking.length} item(s) to fix before you finish`}</h3>
        <p className="muted small">Fix each item, or if it really can't be done, write why. Ben sees every reason.</p>
        <button className="primary" disabled={!summary.ok || job.status === 'submitted' || job.status === 'approved'}
          onClick={async () => {
            if (job.sync?.mode === 'installer') { try { await submitAsInstaller(job); } catch (e) { alert(e.message); } }
            else update({ ...job, status: 'submitted', submittedAt: new Date().toISOString() });
          }}>
          {job.status === 'submitted' ? 'Submitted' : 'Finish and submit for review'}</button>
      </section>
      {!!blocks.length && <section className="card">
        <h3>Must fix</h3>
        <ul className="checklist">
          {blocks.map(c => (
            <li key={c.id} className={job.overrides[c.id]?.trim() ? 'overridden' : ''}>
              <a href={link(c)}>{c.msg}</a>
              <input placeholder="Can't fix? Say why" value={job.overrides[c.id] || ''} onChange={e => setOverride(c.id, e.target.value)} />
            </li>
          ))}
        </ul>
      </section>}
      {!!summary.warnings.length && <section className="card"><h3>Worth a look</h3><Issues list={summary.warnings} /></section>}
    </div>
  );
}

function FormsLoader() {
  const [st, setSt] = useState(null);
  const [msg, setMsg] = useState('');
  const input = useRef(null);
  const refresh = () => import('./lib/forms.js').then(m => m.formsStatus()).then(setSt);
  useEffect(() => { refresh(); }, []);
  async function pick(files) {
    const { loadForms } = await import('./lib/forms.js');
    const r = await loadForms([...files]);
    setMsg([r.stored.length && `Loaded: ${r.stored.join(', ')}.`, r.unknown.length && `Not a KPS form: ${r.unknown.join(', ')}.`].filter(Boolean).join(' '));
    refresh();
  }
  if (!st) return null;
  const missing = st.filter(f => !f.loaded);
  return (
    <div className="small">
      <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden onChange={e => { pick(e.target.files); e.target.value = ''; }} />
      {missing.length
        ? <span className="warn">KPS blank forms not on this computer: {missing.map(f => f.label).join(', ')}. </span>
        : <span className="muted">KPS blank forms loaded on this computer. </span>}
      <button className="ghost xs" onClick={() => input.current.click()}>{missing.length ? 'Load KPS blank forms' : 'Replace forms'}</button>
      {msg && <div className="muted">{msg}</div>}
    </div>
  );
}

function ReviewTab({ job, update, photos, summary, reload }) {
  const onServer = job.sync?.mode === 'reviewer';
  const isInstaller = job.sync?.mode === 'installer';
  async function setStatus(to, local) {
    if (!onServer) { update({ ...job, ...local }); return; }
    try { await setStatusAsReviewer(job, to); reload(); } catch (e) { alert(e.message); }
  }
  const [busy, setBusy] = useState('');
  const [out, setOut] = useState(null);
  const f = k => ({ value: job[k], onChange: v => update({ ...job, [k]: v }) });
  async function build() {
    setBusy('Building package…'); setOut(null);
    try {
      const t0 = performance.now();
      const [{ buildPackage }, { fetchTemplate }] = await Promise.all([import('./lib/pkg.js'), import('./lib/forms.js')]);
      const r = await buildPackage(job, photos, { fetchTemplate });
      const url = URL.createObjectURL(new Blob([r.bytes], { type: 'application/pdf' }));
      setOut({ ...r, url, mb: (r.bytes.length / 1e6).toFixed(1), s: ((performance.now() - t0) / 1000).toFixed(1) });
    } catch (e) { alert(e.message); console.error(e); }
    setBusy('');
  }
  async function exportFile() {
    const blob = await exportJob(job.id);
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `SRO ${job.sro || 'draft'} survey.json` });
    a.click();
  }
  return (
    <div className="stack">
      <section className="card">
        <h3>Exceptions</h3>
        {!summary.overridden.length && !summary.blocking.length && !summary.warnings.length && <p className="muted">Nothing flagged.</p>}
        {!!summary.blocking.length && <><div className="field-label">Still open ({summary.blocking.length})</div><Issues list={summary.blocking} /></>}
        {!!summary.overridden.length && <><div className="field-label">Installer couldn't fix ({summary.overridden.length})</div>
          <ul className="issues">{summary.overridden.map(c => <li key={c.id} className="block">{c.msg} <i>Reason: {job.overrides[c.id]}</i></li>)}</ul></>}
        {!!summary.warnings.length && <><div className="field-label">Warnings ({summary.warnings.length})</div><Issues list={summary.warnings} /></>}
      </section>
      <section className="card">
        <h3>Ben's review</h3>
        <Text label="Fix list for the installer" {...f('fixList')} multiline wide />
        <Text label="Review notes (not sent to KPS)" {...f('reviewNotes')} multiline wide />
        <div className="row gap wrap">
          <button disabled={!job.fixList?.trim() || isInstaller} onClick={() => setStatus('changes', { status: 'changes' })}>Send back with fix list</button>
          <button className="primary" disabled={isInstaller} onClick={() => setStatus('approved', { status: 'approved', approvedAt: new Date().toISOString() })}>Approve</button>
          {(onServer ? job.status === 'approved' : job.status !== 'draft') && <button className="ghost" disabled={isInstaller} onClick={() => setStatus('changes', { status: 'draft' })}>Reopen{onServer ? ' (admin)' : ' as draft'}</button>}
        </div>
      </section>
      {onServer && <LinksCard job={job} />}
      {!job.sync?.mode && getToken() && <section className="card">
        <h3>Server</h3>
        <p className="muted small">This survey is only on this computer. Putting it on the server lets you send an installer link. Photos already taken here stay on this computer.</p>
        <button onClick={async () => { try { await putOnServer(job); reload(); } catch (e) { alert(e.message); } }}>Put on server</button>
      </section>}
      <section className="card">
        <h3>Package</h3>
        <p className="muted small">Builds the KPS PDF on this computer: cover, Scope Forms, Door Info Sheets, lineup tables, drawings, photos 6 per page, signed SRO.</p>
        <FormsLoader />
        <div className="row gap wrap">
          <button className="primary" onClick={build} disabled={!!busy}>{busy || 'Build package PDF'}</button>
          <button onClick={exportFile}>Export survey file</button>
          <button className="ghost danger" onClick={async () => { if (confirm(`Delete this survey and its photos from this device?${onServer ? ' It stays on the server.' : ''}${isInstaller ? ' Anything not yet sent is lost.' : ''}`)) { await deleteJob(job.id); clearCreds(job.id); go('/'); } }}>Remove from this device</button>
          {onServer && <button className="ghost danger" onClick={async () => {
            if (!confirm(`Delete SRO ${job.sro || '(no SRO)'} from the server for everyone, with its photos and links? This cannot be undone. (Admin only.)`)) return;
            try { await reviewer.remove(job.id); await deleteJob(job.id); go('/'); } catch (e) { alert(e.message); }
          }}>Delete from server</button>}
        </div>
        {out && <p>{out.pages} pages, {out.mb} MB, built in {out.s} s. <a href={out.url} target="_blank" rel="noreferrer">Open</a> · <a href={out.url} download={out.filename}>Download</a>
          {job.status !== 'approved' && <span className="warn"> · Not approved yet: draft package.</span>}</p>}
      </section>
    </div>
  );
}
