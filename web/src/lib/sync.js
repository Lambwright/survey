// Sync engine: one survey at a time, safe to call as often as you like.
//   1. push the survey if it changed here (version-checked; a clash becomes a
//      "conflict" for the person to settle, never a silent overwrite)
//   2. installer: upload photos not yet sent, then queued photo deletions
//   3. pull the server copy: status always; the whole survey when the server
//      is newer and nothing here is unsent. Reviewer: download missing photos.
// Offline is normal: everything stays queued on the device.

import { ApiError, isOffline, docForServer } from './api.js';

export const events = new EventTarget();
const EDITABLE = ['draft', 'changes'];

export function makeSync({ db, api, now = () => new Date().toISOString() }) {
  const running = new Map();

  async function run(id) {
    let job = await db.getJob(id);
    const mode = job?.sync?.mode;
    if (!mode) return null;
    const creds = mode === 'installer' ? api.getCreds(id) : null;
    if (mode === 'installer' && !creds) return finish(id, { error: 'This phone has lost its survey link. Open the link from Ben again.' });
    const srv = mode === 'installer'
      ? { get: () => api.installer.get(creds), save: (v, d) => api.installer.save(creds, v, d) }
      : { get: () => api.reviewer.get(id), save: (v, d) => api.reviewer.save(id, v, d) };

    try {
      // 1. Push
      if (job.sync.dirty && !job.sync.conflict) {
        const sentAt = job.updatedAt;
        try {
          const res = await srv.save(job.sync.version, docForServer(job));
          job = await db.patchJob(id, j => ({ ...j, sync: { ...j.sync, version: res.version, dirty: j.updatedAt !== sentAt } }));
        } catch (e) {
          if (e.status === 409) job = await db.patchJob(id, j => ({ ...j, sync: { ...j.sync, conflict: e.body.current || {} } }));
          else if (e.status !== 423) throw e; // 423: read-only now; the pull below brings the new status
        }
      }

      // 2. Installer photos
      if (mode === 'installer' && EDITABLE.includes(job.status)) {
        for (const p of await db.listPhotos(id)) {
          if (p.uploaded) continue;
          try {
            await api.installer.putPhoto(creds, p);
            await db.markPhotoUploaded(p.id, db.photoRev(p));
          } catch (e) {
            if (e.status === 423) break;
            throw e;
          }
        }
        for (const pid of job.sync.deletedPhotos || []) {
          try {
            await api.installer.deletePhoto(creds, pid);
          } catch (e) {
            if (e.status !== 404) throw e;
          }
          job = await db.patchJob(id, j => ({ ...j, sync: { ...j.sync, deletedPhotos: (j.sync.deletedPhotos || []).filter(x => x !== pid) } }));
        }
      }

      // 3. Pull
      const remote = await srv.get();
      let pulled = false;
      job = await db.patchJob(id, j => {
        const s = { ...j.sync, lastSyncAt: now(), error: null, offline: false };
        if (remote.version > s.version && !s.dirty && !s.conflict) {
          pulled = true;
          return { ...remote.doc, status: remote.status, updatedAt: j.updatedAt, sync: { ...s, version: remote.version } };
        }
        return { ...j, status: remote.status, sync: s };
      });
      if (mode === 'reviewer') pulled = (await pullPhotos(id, remote.photos || [])) || pulled;
      return finish(id, { pulled });
    } catch (e) {
      if (isOffline(e)) return finish(id, { offline: true });
      const msg = e instanceof ApiError ? e.message : String(e.message || e);
      return finish(id, { error: msg, code: e.code, status: e.status });
    }
  }

  // Reviewer copy follows the server: fetch photos it lacks, drop ones deleted there.
  async function pullPhotos(id, list) {
    const local = await db.listPhotos(id);
    const have = new Set(local.map(p => p.id));
    const there = new Set(list.map(p => p.id));
    let changed = false;
    for (const m of list) {
      if (have.has(m.id)) continue;
      const blob = await api.reviewer.photo(m.id);
      await db.putPhoto({ id: m.id, jobId: id, boxId: m.box_id, shot: m.shot, seq: m.seq, caption: m.caption, note: m.note, w: m.w, h: m.h, takenAt: m.taken_at, blob, uploaded: true });
      changed = true;
    }
    for (const p of local) if (p.uploaded && !there.has(p.id)) { await db.deletePhoto(p.id); changed = true; }
    return changed;
  }

  async function finish(id, r) {
    if (r.offline || r.error) {
      await db.patchJob(id, j => (j ? { ...j, sync: { ...j.sync, offline: !!r.offline, error: r.error || null } } : undefined));
    }
    const job = await db.getJob(id);
    const pending = job ? (await db.listPhotos(id)).filter(p => !p.uploaded).length : 0;
    const out = { id, ...r, pendingPhotos: job?.sync?.mode === 'installer' ? pending : 0, sync: job?.sync };
    events.dispatchEvent(new CustomEvent('synced', { detail: out }));
    return out;
  }

  return {
    syncJob(id) {
      if (!running.has(id)) running.set(id, run(id).finally(() => running.delete(id)));
      return running.get(id);
    },
  };
}
