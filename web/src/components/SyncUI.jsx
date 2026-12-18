import { useEffect, useState } from 'react';
import { getJob, putJob, patchJob, listPhotos } from '../lib/db.js';
import { installer, reviewer, setCreds, getCreds, getToken, signIn, signOut, docForServer, isOffline } from '../lib/api.js';
import { sync } from '../lib/appSync.js';

const go = path => { location.hash = path; };
const hhmm = iso => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');

// ---- Ben: Einbau ID sign-in (same account and session as the other suite apps) ----
export function SignIn() {
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await signIn(u.trim(), p); go('/'); } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  return (
    <main className="stack narrow">
      <h2>Reviewer sign-in</h2>
      <p className="muted small">Einbau ID, same as HANDOFF and HELM. Installers don't sign in: they use the link and PIN Ben sends.</p>
      <form className="card stack" onSubmit={submit}>
        <label className="field"><span className="field-label">Username</span><input autoComplete="username" value={u} onChange={e => setU(e.target.value)} /></label>
        <label className="field"><span className="field-label">Password</span><input type="password" autoComplete="current-password" value={p} onChange={e => setP(e.target.value)} /></label>
        {err && <div className="field-hint err">{err}</div>}
        <div className="row gap"><button className="primary" disabled={busy || !u || !p}>{busy ? 'Signing in…' : 'Sign in'}</button><a href="#/" className="ghost">Cancel</a></div>
      </form>
    </main>
  );
}

export function signOutAndGoHome() { signOut(); go('/'); }

// ---- Installer: opened from Ben's link (#/i/<token>), asks for the PIN once ----
export function InstallerEntry({ token }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    const creds = { token, pin };
    try {
      const remote = await installer.get(creds);
      const local = await getJob(remote.id);
      if (local?.sync?.dirty) {
        // Unsent work on this phone wins; sync will check versions.
        await patchJob(remote.id, j => ({ ...j, sync: { ...j.sync, mode: 'installer' } }));
      } else {
        await putJob({ ...remote.doc, status: remote.status, sync: { mode: 'installer', version: remote.version, dirty: false } });
      }
      setCreds(remote.id, creds);
      location.replace(`#/job/${remote.id}/job`); // drop the token from the address bar and history
      sync.syncJob(remote.id);
    } catch (x) {
      setErr(isOffline(x) ? 'No connection. Open the link again when you have signal (only needed once).' : x.message);
    }
    setBusy(false);
  }
  return (
    <main className="stack narrow">
      <h2>Open survey</h2>
      <p className="muted small">Enter the 6-digit PIN Ben sent with this link. You only need signal for this step; after that the survey works offline and sends itself when you have signal.</p>
      <form className="card stack" onSubmit={submit}>
        <label className="field"><span className="field-label">PIN</span>
          <input className="pin" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} /></label>
        {err && <div className="field-hint err">{err}</div>}
        <button className="primary" disabled={busy || pin.length !== 6}>{busy ? 'Opening…' : 'Open survey'}</button>
      </form>
    </main>
  );
}

// ---- Status line under the job header ----
export function SyncBar({ job, photos, signedIn }) {
  const [busy, setBusy] = useState(false);
  const s = job.sync || {};
  if (!s.mode) {
    return <div className="syncbar muted small">On this device only.{signedIn ? ' Put it on the server from Review & package.' : ''}</div>;
  }
  const pending = s.mode === 'installer' ? photos.filter(p => !p.uploaded).length : 0;
  const waiting = [s.dirty && 'changes', pending && `${pending} photo${pending > 1 ? 's' : ''}`].filter(Boolean).join(' and ');
  const now = async () => { setBusy(true); await sync.syncJob(job.id); setBusy(false); };
  let text, cls = '';
  const Waiting = waiting && waiting[0].toUpperCase() + waiting.slice(1);
  if (s.conflict) { text = 'Not sent: changed on another device (see below).'; cls = 'warn'; }
  else if (s.error) { text = `Not synced: ${s.error}`; cls = 'err'; }
  else if (s.offline) { text = waiting ? `Offline. ${Waiting} saved on this device; they send when there's signal.` : 'Offline. Everything is saved on this device.'; cls = 'warn'; }
  else if (waiting) text = `Sending ${waiting}…`;
  else text = s.lastSyncAt ? `Synced ${hhmm(s.lastSyncAt)}` : 'Not synced yet';
  return (
    <div className={`syncbar small ${cls}`}>
      <span>{text}</span>
      <button className="ghost xs" disabled={busy} onClick={now}>{busy ? 'Syncing…' : 'Sync now'}</button>
    </div>
  );
}

// ---- Two devices changed the same survey ----
export function ConflictBanner({ job, onResolved }) {
  const c = job.sync?.conflict;
  const [busy, setBusy] = useState(false);
  if (!c) return null;
  async function useServer() {
    if (!confirm('Replace this device\'s copy with the server copy? Changes made here since the last sync are lost (photos are kept).')) return;
    setBusy(true);
    try {
      const remote = job.sync.mode === 'installer' ? await installer.get(getCreds(job.id)) : await reviewer.get(job.id);
      await patchJob(job.id, j => ({ ...remote.doc, status: remote.status, sync: { ...j.sync, version: remote.version, dirty: false, conflict: null } }));
      await sync.syncJob(job.id);
      onResolved();
    } catch (e) { alert(e.message); }
    setBusy(false);
  }
  async function keepMine() {
    if (!confirm('Send this device\'s copy and overwrite the server copy?')) return;
    setBusy(true);
    await patchJob(job.id, j => ({ ...j, sync: { ...j.sync, version: c.version, conflict: null, dirty: true } }));
    await sync.syncJob(job.id);
    onResolved();
    setBusy(false);
  }
  return (
    <div className="banner changes stack">
      <div><b>This survey was changed on another device</b> (server copy v{c.version}{c.status ? `, ${c.status}` : ''}). Your changes here haven't been sent.</div>
      <div className="row gap wrap">
        <button disabled={busy} onClick={useServer}>Use the server copy</button>
        <button disabled={busy} onClick={keepMine}>Keep mine (overwrite server)</button>
      </div>
    </div>
  );
}

// ---- Ben: surveys on the server that aren't on this computer ----
export function ServerSurveys({ localIds }) {
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState('');
  useEffect(() => {
    if (!getToken()) { setState({ signedOut: true }); return; }
    reviewer.list().then(r => setState({ list: r.surveys })).catch(e => setState({ error: e }));
  }, []);
  async function open(id) {
    setBusy(id);
    try {
      const remote = await reviewer.get(id);
      await putJob({ ...remote.doc, status: remote.status, sync: { mode: 'reviewer', version: remote.version, dirty: false } });
      go(`/job/${id}/review`);
      sync.syncJob(id);
    } catch (e) { alert(e.message); }
    setBusy('');
  }
  if (state.signedOut) return <p className="small"><a href="#/signin">Reviewer sign-in</a> <span className="muted">(Ben: see every survey on the server)</span></p>;
  if (state.loading) return <p className="muted small">Checking the server…</p>;
  if (state.error) {
    const e = state.error;
    if (e.status === 401) return <p className="small warn">Signed out of Einbau ID. <a href="#/signin">Sign in again</a></p>;
    if (e.status === 403) return <p className="small warn">This Einbau ID has no SURVEY access. Ask for it in HELM. <button className="ghost xs" onClick={signOutAndGoHome}>Sign out</button></p>;
    return <p className="small muted">Server not reachable ({e.message}). Working from this device.</p>;
  }
  const others = state.list.filter(s => !localIds.has(s.id));
  return (
    <section className="stack">
      <div className="row between"><h3>On the server{others.length ? ` (${others.length} not on this computer)` : ''}</h3><button className="ghost xs" onClick={signOutAndGoHome}>Sign out</button></div>
      {!state.list.length && <p className="muted small">No surveys on the server yet.</p>}
      {others.map(s => (
        <button key={s.id} className="card job-row left" disabled={!!busy} onClick={() => open(s.id)}>
          <div><b>SRO {s.sro || '—'}</b> · {s.customer} #{s.store_no || '?'} {s.city}</div>
          <div className="muted small">{s.status} · {s.photo_count} photos · updated {String(s.updated_at).slice(0, 16).replace('T', ' ')} {busy === s.id ? '· downloading…' : ''}</div>
        </button>
      ))}
    </section>
  );
}

// ---- Ben: put a device-only survey on the server ----
export async function putOnServer(job) {
  const row = await reviewer.create(docForServer(job));
  await patchJob(job.id, j => ({ ...j, sync: { mode: 'reviewer', version: row.version, dirty: false } }));
  await sync.syncJob(job.id);
}

// ---- Ben: installer links for one survey ----
export function LinksCard({ job }) {
  const [links, setLinks] = useState(null);
  const [fresh, setFresh] = useState(null);
  const [label, setLabel] = useState(job.installer || '');
  const [err, setErr] = useState('');
  const load = () => reviewer.get(job.id).then(r => setLinks(r.links)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [job.id]);
  async function make() {
    setErr('');
    try { setFresh(await reviewer.createLink(job.id, label)); load(); } catch (e) { setErr(e.message); }
  }
  async function revoke(l) {
    if (!confirm(`Turn off the link for ${l.label || 'this installer'}? Their phone stops syncing.`)) return;
    try { await reviewer.revokeLink(job.id, l.id); load(); } catch (e) { setErr(e.message); }
  }
  const msg = fresh && `Survey for SRO ${job.sro} (${job.customer} #${job.storeNo} ${job.city}): ${fresh.url}\nPIN: ${fresh.pin}`;
  const copy = t => navigator.clipboard?.writeText(t);
  return (
    <section className="card">
      <h3>Installer link</h3>
      {job.status === 'approved' && <p className="muted small">Approved surveys are read-only, so no new links.</p>}
      {job.status !== 'approved' && <div className="row gap wrap end">
        <label className="field"><span className="field-label">Who it's for</span><input value={label} onChange={e => setLabel(e.target.value)} placeholder="Installer name" /></label>
        <button className="primary" onClick={make}>Make link</button>
      </div>}
      {fresh && <div className="linkbox stack">
        <div className="small"><b>Send this now.</b> The PIN is shown only once; only a scrambled copy is kept.</div>
        <code className="wrap">{fresh.url}</code>
        <div>PIN <b className="pinshow">{fresh.pin}</b> · expires {new Date(fresh.expiresAt).toLocaleDateString()}</div>
        <div className="row gap wrap"><button className="xs" onClick={() => copy(msg)}>Copy message</button><button className="xs" onClick={() => copy(fresh.url)}>Copy link</button><button className="ghost xs" onClick={() => setFresh(null)}>Done</button></div>
      </div>}
      {err && <div className="field-hint err">{err}</div>}
      {links?.length > 0 && <ul className="links small">{links.map(l => (
        <li key={l.id}><b>{l.label || 'Unnamed'}</b> · {l.state}{l.last_used_at ? ` · last used ${String(l.last_used_at).slice(0, 16).replace('T', ' ')}` : ' · not used yet'} · expires {String(l.expires_at).slice(0, 10)}
          {l.state === 'ok' && <button className="ghost xs danger" onClick={() => revoke(l)}>Turn off</button>}</li>
      ))}</ul>}
    </section>
  );
}

// Installer submit: everything must be on the server first.
export async function submitAsInstaller(job) {
  const r = await sync.syncJob(job.id);
  if (r?.offline) throw new Error('No connection. Submit when you have signal; your work is saved on this phone.');
  if (r?.error) throw new Error(r.error);
  const fresh = await getJob(job.id);
  const waiting = (await listPhotos(job.id)).filter(p => !p.uploaded).length;
  if (fresh.sync?.conflict) throw new Error('Settle the "changed on another device" message first.');
  if (fresh.sync?.dirty || waiting) throw new Error(`Still sending ${waiting ? `${waiting} photos` : 'changes'}. Stay in signal and try again in a moment.`);
  await installer.submit(getCreds(job.id));
  await sync.syncJob(job.id);
}

// Ben's status buttons: push any edits (fix list), then change status on the server.
export async function setStatusAsReviewer(job, to) {
  const r = await sync.syncJob(job.id);
  if (r?.offline) throw new Error('No connection.');
  const fresh = await getJob(job.id);
  if (fresh.sync?.conflict) throw new Error('Settle the "changed on another device" message first.');
  if (fresh.sync?.dirty) throw new Error('Your edits haven\'t reached the server yet. Try again in a moment.');
  await reviewer.status(job.id, to);
  await sync.syncJob(job.id);
}
