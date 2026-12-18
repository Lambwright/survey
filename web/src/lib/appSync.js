// The app's sync instance, wired to IndexedDB and the workers, plus when it runs:
// shortly after an edit, when the phone comes back online, and every minute.
import * as db from './db.js';
import * as api from './api.js';
import { makeSync, events } from './sync.js';

export { events };
export const sync = makeSync({ db, api });

const timers = new Map();
export function syncSoon(id, ms = 2500) {
  clearTimeout(timers.get(id));
  timers.set(id, setTimeout(() => { timers.delete(id); sync.syncJob(id); }, ms));
}

async function syncAll() {
  for (const j of await db.listJobs()) if (j.sync?.mode) await sync.syncJob(j.id);
}
let started = false;
export function startBackgroundSync() {
  if (started) return;
  started = true;
  addEventListener('online', syncAll);
  setInterval(() => { if (navigator.onLine !== false) syncAll(); }, 60_000);
  syncAll();
}
