// On-device storage (IndexedDB). Jobs are JSON; photos are JPEG blobs with metadata.
// Sync with survey-worker lives in sync.js; job.sync holds its device-only state.
const DB = 'survey', VER = 2; // v2: 'files' (KPS blank forms, loaded once on Ben's computer)
let dbp;

function open() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('jobs')) db.createObjectStore('jobs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' }).createIndex('jobId', 'jobId');
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'name' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const listJobs = () => tx('jobs', 'readonly', s => req(s.getAll()));
export const getJob = id => tx('jobs', 'readonly', s => req(s.get(id)));
export const putJob = job => tx('jobs', 'readwrite', s => req(s.put({ ...job, updatedAt: new Date().toISOString() })));
// Read-modify-write in one transaction, so the sync engine and the editor
// never overwrite each other's fields. fn(current) returns the new job, or
// undefined to leave it alone.
export const patchJob = (id, fn) => tx('jobs', 'readwrite', async s => {
  const cur = await req(s.get(id));
  const next = fn(cur);
  if (next) await req(s.put(next));
  return next ?? cur;
});

// An edit from the screen: keeps whatever sync state is stored, and marks the
// survey as needing upload if it's a server survey.
export const saveEdit = job => patchJob(job.id, cur => ({
  ...job,
  sync: cur?.sync ? { ...cur.sync, dirty: true } : job.sync,
  updatedAt: new Date().toISOString(),
}));

export async function deleteJob(id) {
  const photos = await listPhotos(id);
  await tx('photos', 'readwrite', s => Promise.all(photos.map(p => req(s.delete(p.id)))));
  await tx('jobs', 'readwrite', s => req(s.delete(id)));
}

export const listPhotos = jobId => tx('photos', 'readonly', s => req(s.index('jobId').getAll(jobId)));
export const putPhoto = p => tx('photos', 'readwrite', s => req(s.put(p)));
export const deletePhoto = id => tx('photos', 'readwrite', s => req(s.delete(id)));
export const getFile = name => tx('files', 'readonly', s => req(s.get(name)));
export const putFile = f => tx('files', 'readwrite', s => req(s.put(f)));
export const getPhoto = id => tx('photos', 'readonly', s => req(s.get(id)));
// Marks a photo uploaded only if it wasn't edited while the upload ran.
export const markPhotoUploaded = (id, rev) => tx('photos', 'readwrite', async s => {
  const p = await req(s.get(id));
  if (p && (p.editedAt || p.takenAt) === rev) await req(s.put({ ...p, uploaded: true }));
});
export const photoRev = p => p.editedAt || p.takenAt;

export async function storageInfo() {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : {};
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
  return { usage: est.usage, quota: est.quota, persisted };
}
export const requestPersist = () => (navigator.storage?.persist ? navigator.storage.persist() : Promise.resolve(false));

// ---- Export / import a whole survey as one file (the always-available fallback) ----
const toB64 = blob => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });

export async function exportJob(id) {
  const job = await getJob(id);
  const photos = await listPhotos(id);
  const ph = [];
  for (const p of photos) { const { blob, ...meta } = p; ph.push({ ...meta, data: await toB64(blob) }); }
  return new Blob([JSON.stringify({ kind: 'einbau-survey', version: 1, job, photos: ph })], { type: 'application/json' });
}

export async function importJob(file) {
  const data = JSON.parse(await file.text());
  if (data.kind !== 'einbau-survey') throw new Error('Not a survey export file.');
  await putJob(data.job);
  for (const { data: url, ...meta } of data.photos) await putPhoto({ ...meta, blob: await (await fetch(url)).blob() });
  return data.job.id;
}
