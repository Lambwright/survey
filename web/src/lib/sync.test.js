import { describe, it, expect, beforeEach } from 'vitest';
import { makeSync } from './sync.js';
import { ApiError } from './api.js';

// In-memory stand-ins for IndexedDB (db.js) and the worker (api.js).
function memDb() {
  const jobs = new Map(), photos = new Map();
  const clone = x => (x ? structuredClone(x) : x);
  return {
    jobs, photos,
    getJob: async id => clone(jobs.get(id)),
    listJobs: async () => [...jobs.values()].map(clone),
    patchJob: async (id, fn) => { const next = fn(clone(jobs.get(id))); if (next) jobs.set(id, clone(next)); return clone(next ?? jobs.get(id)); },
    listPhotos: async id => [...photos.values()].filter(p => p.jobId === id).map(clone),
    putPhoto: async p => void photos.set(p.id, clone(p)),
    deletePhoto: async id => void photos.delete(id),
    markPhotoUploaded: async (id, rev) => { const p = photos.get(id); if (p && (p.editedAt || p.takenAt) === rev) p.uploaded = true; },
    photoRev: p => p.editedAt || p.takenAt,
  };
}

function fakeServer() {
  const s = { version: 1, status: 'draft', doc: null, photos: new Map(), offline: false, calls: [], hooks: {} };
  const guard = name => { s.calls.push(name); if (s.offline) throw new ApiError(0, {}); };
  const save = (v, doc) => {
    guard('save');
    if (!['draft', 'changes'].includes(s.status)) throw new ApiError(423, { error: 'read_only' });
    if (v !== s.version) throw new ApiError(409, { error: 'version_conflict', current: { version: s.version, status: s.status } });
    s.doc = doc; s.version += 1;
    s.hooks.afterSave?.();
    return { version: s.version };
  };
  const get = () => { guard('get'); return { id: s.doc.id, version: s.version, status: s.status, doc: { ...s.doc, status: s.status }, photos: [...s.photos.values()] }; };
  s.api = {
    getCreds: () => ({ token: 't', pin: '123456' }),
    installer: {
      get: async () => get(),
      save: async (_c, v, d) => save(v, d),
      putPhoto: async (_c, p) => { guard('putPhoto'); s.hooks.duringUpload?.(p); s.photos.set(p.id, { id: p.id, box_id: p.boxId, shot: p.shot, seq: p.seq }); return { ok: true }; },
      deletePhoto: async (_c, id) => { guard('deletePhoto'); if (!s.photos.delete(id)) throw new ApiError(404, {}); return { ok: true }; },
    },
    reviewer: {
      get: async () => get(),
      save: async (_id, v, d) => save(v, d),
      photo: async id => { guard('photo'); return new Blob([id]); },
    },
  };
  return s;
}

const T0 = '2026-12-04T10:00:00.000Z';
let db, srv, sync;
const job = (x = {}) => ({ id: 'job-1', sro: 'S1', status: 'draft', boxes: [], updatedAt: T0, sync: { mode: 'installer', version: 1, dirty: false }, ...x });
const photo = (id, x = {}) => ({ id, jobId: 'job-1', boxId: 'b1', shot: 'door', seq: 0, takenAt: T0, uploaded: false, blob: new Blob(['x']), ...x });

beforeEach(() => {
  db = memDb();
  srv = fakeServer();
  srv.doc = { id: 'job-1', sro: 'S1', boxes: [] };
  sync = makeSync({ db, api: srv.api, now: () => '2026-12-04T11:00:00.000Z' });
});

describe('sync engine', () => {
  it('sends changes and photos, then marks them sent', async () => {
    db.jobs.set('job-1', job({ city: 'Testville', sync: { mode: 'installer', version: 1, dirty: true } }));
    db.photos.set('p1', photo('p1'));
    db.photos.set('p2', photo('p2', { uploaded: true }));
    const r = await sync.syncJob('job-1');
    expect(srv.doc.city).toBe('Testville');
    expect(srv.doc.sync).toBeUndefined(); // device-only fields never leave the phone
    expect(srv.calls.filter(c => c === 'putPhoto')).toHaveLength(1);
    expect(db.jobs.get('job-1').sync).toMatchObject({ version: 2, dirty: false, error: null, lastSyncAt: '2026-12-04T11:00:00.000Z' });
    expect(r.pendingPhotos).toBe(0);
  });

  it('offline keeps everything queued', async () => {
    db.jobs.set('job-1', job({ sync: { mode: 'installer', version: 1, dirty: true } }));
    db.photos.set('p1', photo('p1'));
    srv.offline = true;
    const r = await sync.syncJob('job-1');
    expect(r).toMatchObject({ offline: true, pendingPhotos: 1 });
    expect(db.jobs.get('job-1').sync).toMatchObject({ dirty: true, offline: true, version: 1 });
  });

  it('a clash becomes a conflict, never a silent overwrite', async () => {
    srv.version = 3; srv.doc = { id: 'job-1', sro: 'S1', city: 'Server edit', boxes: [] };
    db.jobs.set('job-1', job({ city: 'Phone edit', sync: { mode: 'installer', version: 1, dirty: true } }));
    await sync.syncJob('job-1');
    const j = db.jobs.get('job-1');
    expect(j.city).toBe('Phone edit');
    expect(j.sync.conflict).toEqual({ version: 3, status: 'draft' });
    expect(srv.doc.city).toBe('Server edit');
    // Next sync doesn't retry the push while the conflict stands.
    srv.calls = [];
    await sync.syncJob('job-1');
    expect(srv.calls).not.toContain('save');
  });

  it('takes the server copy when it is newer and nothing here is unsent', async () => {
    srv.version = 4; srv.status = 'changes'; srv.doc = { id: 'job-1', sro: 'S1', fixList: 'Re-shoot door 2', boxes: [] };
    db.jobs.set('job-1', job());
    const r = await sync.syncJob('job-1');
    expect(r.pulled).toBe(true);
    expect(db.jobs.get('job-1')).toMatchObject({ fixList: 'Re-shoot door 2', status: 'changes', sync: { version: 4, mode: 'installer' } });
  });

  it('an edit made while the survey was uploading stays queued', async () => {
    db.jobs.set('job-1', job({ sync: { mode: 'installer', version: 1, dirty: true } }));
    srv.hooks.afterSave = () => { const j = db.jobs.get('job-1'); db.jobs.set('job-1', { ...j, city: 'typed meanwhile', updatedAt: '2026-12-04T10:00:05.000Z' }); };
    await sync.syncJob('job-1');
    expect(db.jobs.get('job-1').sync).toMatchObject({ version: 2, dirty: true });
    expect(db.jobs.get('job-1').city).toBe('typed meanwhile');
  });

  it('a photo marked up while uploading is sent again', async () => {
    db.jobs.set('job-1', job());
    db.photos.set('p1', photo('p1'));
    srv.hooks.duringUpload = () => { db.photos.get('p1').editedAt = '2026-12-04T10:00:09.000Z'; };
    await sync.syncJob('job-1');
    expect(db.photos.get('p1').uploaded).toBe(false);
    srv.hooks.duringUpload = null;
    await sync.syncJob('job-1');
    expect(db.photos.get('p1').uploaded).toBe(true);
  });

  it('sends queued photo deletions, tolerating ones already gone', async () => {
    srv.photos.set('gone', { id: 'gone' });
    db.jobs.set('job-1', job({ sync: { mode: 'installer', version: 1, dirty: false, deletedPhotos: ['gone', 'never-uploaded'] } }));
    await sync.syncJob('job-1');
    expect(srv.photos.has('gone')).toBe(false);
    expect(db.jobs.get('job-1').sync.deletedPhotos).toEqual([]);
  });

  it('after submit the phone stops uploading and shows the new status', async () => {
    srv.status = 'submitted'; srv.version = 2;
    db.jobs.set('job-1', job({ status: 'submitted' }));
    db.photos.set('p1', photo('p1'));
    await sync.syncJob('job-1');
    expect(srv.calls).not.toContain('putPhoto');
  });

  it('reviewer copy downloads new photos and drops ones deleted on the server', async () => {
    srv.photos.set('a', { id: 'a', box_id: 'b1', shot: 'door', seq: 0, caption: 'c', note: '', w: 10, h: 10, taken_at: T0 });
    db.jobs.set('job-1', job({ sync: { mode: 'reviewer', version: 1, dirty: false } }));
    db.photos.set('old', photo('old', { uploaded: true }));
    db.photos.set('local-only', photo('local-only', { uploaded: false }));
    const r = await sync.syncJob('job-1');
    expect(r.pulled).toBe(true);
    expect([...db.photos.keys()].sort()).toEqual(['a', 'local-only']);
    expect(db.photos.get('a')).toMatchObject({ boxId: 'b1', shot: 'door', uploaded: true });
    expect(srv.calls).not.toContain('putPhoto');
  });

  it('runs one sync per survey at a time', async () => {
    db.jobs.set('job-1', job({ sync: { mode: 'installer', version: 1, dirty: true } }));
    await Promise.all([sync.syncJob('job-1'), sync.syncJob('job-1'), sync.syncJob('job-1')]);
    expect(srv.calls.filter(c => c === 'save')).toHaveLength(1);
  });

  it('device-only surveys are left alone', async () => {
    db.jobs.set('job-1', job({ sync: undefined }));
    expect(await sync.syncJob('job-1')).toBeNull();
    expect(srv.calls).toEqual([]);
  });
});
