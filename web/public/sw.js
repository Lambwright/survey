// Offline app shell. Survey data and photos live in IndexedDB, not here.
// The build fills in FILES (every built file) and VERSION (see vite.config.js), so one online
// visit is enough to open SURVEY with no signal, including the parts that load on demand.
const VERSION = '__VERSION__';
const FILES = ['__FILES__'];
const CACHE = `survey-shell-${VERSION}`;
// All or nothing: if any file fails, the install fails and the browser tries again next visit.
// No skipWaiting: a new version takes over once open SURVEY tabs close, so a survey in progress keeps its files.
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('survey-shell-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

// Opening the app: newest from the network, or this version's copy if there's no answer in 4 seconds.
async function openApp(req) {
  const saved = await caches.open(CACHE).then(c => c.match('./index.html'));
  if (!saved) return fetch(req);
  const slow = new Promise(r => setTimeout(r, 4000, saved));
  return Promise.race([fetch(req).then(r => (r.ok ? r : saved), () => saved), slow]);
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // Built files have hashed names, so a cached copy is never stale.
  e.respondWith(req.mode === 'navigate' ? openApp(req) : caches.match(req).then(hit => hit || fetch(req)));
});
