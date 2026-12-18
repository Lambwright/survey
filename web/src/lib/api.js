// Talking to survey-worker and auth-worker.
// Dev: Vite proxies /r/, /i/ and /auth/ (same-origin, no CORS). Prod: straight to the workers.

const DEV = import.meta.env?.DEV;
export const WORKER = DEV ? '' : 'https://survey-worker.ben-a90.workers.dev';
const AUTH = DEV ? '' : 'https://auth.ben-a90.workers.dev';
const TOKEN_KEY = 'einbau_id_token'; // shared with the other suite apps on lambwright.github.io

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || body?.reason || body?.error || `HTTP ${status}`);
    this.status = status;
    this.body = body || {};
    this.code = this.body.error || '';
  }
}
// A fetch that never reached the server (offline, DNS, CORS): status 0.
export const isOffline = e => e instanceof ApiError && e.status === 0;

async function call(url, init) {
  let res;
  try {
    res = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    throw new ApiError(0, { message: 'No connection.' });
  }
  const fresh = res.headers.get('X-Refreshed-Token');
  if (fresh) setToken(fresh);
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
  return res;
}
const asJson = r => r.json();

// ---- Ben (Einbau ID) ----
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export const setToken = t => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* private mode */ } };
export const signOut = () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* noop */ } };

const LOGIN_ERRORS = { invalid_credentials: 'Incorrect username or password.', rate_limited: 'Too many attempts. Try again in a few minutes.' };
export async function signIn(username, password) {
  let res;
  try {
    res = await fetch(`${AUTH}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
  } catch {
    throw new Error('No connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) throw new Error(LOGIN_ERRORS[data.error] || data.error || 'Sign-in failed.');
  setToken(data.token);
}

function r(method, path, body) {
  const token = getToken();
  if (!token) return Promise.reject(new ApiError(401, { reason: 'Not signed in.' }));
  return call(`${WORKER}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export const reviewer = {
  me: () => r('GET', '/r/me').then(asJson),
  list: () => r('GET', '/r/surveys').then(asJson),
  get: id => r('GET', `/r/surveys/${id}`).then(asJson),
  create: doc => r('POST', '/r/surveys', doc).then(asJson),
  save: (id, baseVersion, doc) => r('PUT', `/r/surveys/${id}`, { baseVersion, doc }).then(asJson),
  status: (id, to) => r('POST', `/r/surveys/${id}/status`, { to }).then(asJson),
  createLink: (id, label) => r('POST', `/r/surveys/${id}/links`, { label }).then(asJson),
  revokeLink: (id, linkId) => r('POST', `/r/surveys/${id}/links/${linkId}/revoke`).then(asJson),
  remove: id => r('DELETE', `/r/surveys/${id}`).then(asJson),
  readRequest: body => r('POST', '/r/intake/read', body).then(asJson),
  photo: id => r('GET', `/r/photos/${id}`).then(x => x.blob()),
};

// ---- Installer (link token + PIN, kept on this device per survey) ----
const credKey = jobId => `survey_link_${jobId}`;
export const getCreds = jobId => { try { return JSON.parse(localStorage.getItem(credKey(jobId)) || 'null'); } catch { return null; } };
export const setCreds = (jobId, c) => localStorage.setItem(credKey(jobId), JSON.stringify(c));
export const clearCreds = jobId => localStorage.removeItem(credKey(jobId));

function i(creds, method, path, body, extra = {}) {
  const isBlob = typeof Blob !== 'undefined' && body instanceof Blob;
  return call(`${WORKER}${path}`, {
    method,
    headers: { 'X-Survey-Link': creds.token, 'X-Survey-Pin': creds.pin, ...(body !== undefined && !isBlob ? { 'Content-Type': 'application/json' } : {}), ...extra },
    body: isBlob ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export const installer = {
  get: creds => i(creds, 'GET', '/i/survey').then(asJson),
  save: (creds, baseVersion, doc) => i(creds, 'PUT', '/i/survey', { baseVersion, doc }).then(asJson),
  submit: creds => i(creds, 'POST', '/i/survey/submit').then(asJson),
  putPhoto: (creds, p) => i(creds, 'PUT', `/i/photos/${p.id}`, p.blob, {
    'Content-Type': 'image/jpeg',
    'X-Photo-Meta': encodeURIComponent(JSON.stringify({ boxId: p.boxId, shot: p.shot, seq: p.seq, caption: p.caption, note: p.note, w: p.w, h: p.h, takenAt: p.takenAt })),
  }).then(asJson),
  deletePhoto: (creds, id) => i(creds, 'DELETE', `/i/photos/${id}`).then(asJson),
};

// What the server stores: the job minus device-only fields.
export function docForServer(job) {
  const { sync: _s, updatedAt: _u, ...doc } = job;
  return doc;
}
