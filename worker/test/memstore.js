// In-memory stand-in for src/store.js, same functions and same rules, so the
// route tests exercise the real handlers. The SQL itself is only exercised
// against a real Neon branch (see README).

export function memStore() {
  const surveys = new Map(), photos = new Map(), links = new Map(), events = [];
  const now = () => new Date().toISOString();
  return {
    _: { surveys, photos, links, events },
    listSurveys: async () => [...surveys.values()].map(({ doc: _d, ...s }) => ({ ...s, photo_count: [...photos.values()].filter(p => p.survey_id === s.id).length })),
    getSurvey: async id => surveys.get(id) || null,
    // deadline_date is a Date, as Neon returns it for a date column.
    async createSurvey({ id, doc, meta, actor }) {
      if (surveys.has(id)) return null;
      surveys.set(id, { id, doc, version: 1, status: "draft", sro: meta.sro, deadline_date: meta.deadlineDate ? new Date(`${meta.deadlineDate}T00:00:00Z`) : null, created_by: actor, approved_at: null, photos_purged_at: null });
      return { id, version: 1, status: "draft" };
    },
    async saveDoc({ id, doc, baseVersion, actor, statuses, keepReview }) {
      const s = surveys.get(id);
      if (!s || s.version !== baseVersion || !statuses.includes(s.status)) return { ok: false, current: s ? { version: s.version, status: s.status } : null };
      s.doc = keepReview ? { ...doc, reviewNotes: s.doc.reviewNotes ?? "", fixList: s.doc.fixList ?? "" } : doc;
      s.version += 1;
      s.updated_by = actor;
      return { ok: true, version: s.version };
    },
    async setStatus({ id, from, to }) {
      const s = surveys.get(id);
      if (!s || !from.includes(s.status)) return null;
      s.status = to;
      s.version += 1;
      if (to === "approved") s.approved_at = now();
      if (to === "changes") s.approved_at = null;
      return { id, version: s.version, status: to };
    },
    async deleteSurvey(id) {
      surveys.delete(id);
      for (const [k, p] of photos) if (p.survey_id === id) photos.delete(k);
      for (const [k, l] of links) if (l.survey_id === id) links.delete(k);
    },
    listPhotos: async sid => [...photos.values()].filter(p => p.survey_id === sid),
    getPhoto: async id => photos.get(id) || null,
    photoKeys: async sid => [...photos.values()].filter(p => p.survey_id === sid).map(p => p.r2_key),
    async upsertPhoto(p) {
      const e = photos.get(p.id);
      if (e && e.survey_id !== p.survey_id) return null;
      photos.set(p.id, p);
      return { id: p.id };
    },
    async deletePhoto(id, sid) {
      const p = photos.get(id);
      if (!p || p.survey_id !== sid) return null;
      photos.delete(id);
      return { r2_key: p.r2_key };
    },
    createLink: async r => void links.set(r.id, { ...r, failed_pins: 0, revoked_at: null, locked_at: null }),
    listLinks: async sid => [...links.values()].filter(l => l.survey_id === sid).map(({ token_hash: _t, pin_hash: _p, ...l }) => l),
    // A copy, like a real query result: later changes don't show in it.
    async findLinkByTokenHash(h) {
      const l = [...links.values()].find(x => x.token_hash === h);
      return l ? { ...l } : null;
    },
    async revokeLink(id, sid) {
      const l = links.get(id);
      if (!l || l.survey_id !== sid) return null;
      l.revoked_at ??= now();
      return { id };
    },
    async recordPinFailure(id, max) {
      const l = links.get(id);
      l.failed_pins += 1;
      if (l.failed_pins >= max) l.locked_at ??= now();
      return l.failed_pins;
    },
    async claimLinkUse(id, max) {
      const l = links.get(id);
      if (!l || l.locked_at || l.revoked_at || l.failed_pins >= max) return null;
      l.failed_pins = 0;
      l.last_used_at = now();
      return { id };
    },
    dueForPurge: async (cutoff, limit) => [...surveys.values()].filter(s => s.approved_at && new Date(s.approved_at) < cutoff && !s.photos_purged_at).slice(0, limit).map(s => ({ id: s.id })),
    async markPurged(id) {
      for (const [k, p] of photos) if (p.survey_id === id) photos.delete(k);
      surveys.get(id).photos_purged_at = now();
    },
    logEvent: async e => void events.push(e),
    listEvents: async sid => events.filter(e => e.surveyId === sid),
  };
}

export function memBucket() {
  const objs = new Map();
  return {
    objs,
    put: async (k, v) => void objs.set(k, v),
    get: async k => (objs.has(k) ? { body: objs.get(k) } : null),
    delete: async k => { for (const x of [].concat(k)) objs.delete(x); },
  };
}

// AUTH_WORKER fake: "Bearer ben" -> admin, "Bearer rev" -> reviewer, "Bearer nobody" -> no SURVEY role.
export function fakeAuth() {
  const users = {
    ben: { username: "ben", appRoles: { SURVEY: "admin" } },
    rev: { username: "rev", appRoles: { SURVEY: "reviewer" } },
    nobody: { username: "nobody", appRoles: { HANDOFF: "admin" } },
  };
  return {
    reports: [],
    async fetch(url, init) {
      if (url.endsWith("/auth/security/report")) { this.reports.push(JSON.parse(init.body)); return new Response("{}"); }
      const user = users[(init.headers.Authorization || "").slice(7)];
      return new Response(JSON.stringify(user ? { valid: true, user } : { valid: false }));
    },
  };
}
