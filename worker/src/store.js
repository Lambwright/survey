// All SQL lives here. Handlers only call these functions, so tests can swap in
// the in-memory store in test/memstore.js. Keep the two in step.

import { neon } from "@neondatabase/serverless";

const LIST_COLS = "id, version, status, sro, customer, store_no, city, deadline_date, created_by, created_at, updated_by, updated_at, submitted_at, approved_at, photos_purged_at";

export function neonStore(env) {
  let client = null;
  // Lazy: a bad/missing DATABASE_URL breaks DB routes with a clear 500, not /health.
  const sql = (...a) => (client ??= neon(env.DATABASE_URL))(...a);
  const q = (text, params) => (client ??= neon(env.DATABASE_URL)).query(text, params);
  const one = rows => rows[0] || null;

  return {
    listSurveys: () => q(`select ${LIST_COLS}, (select count(*)::int from photos p where p.survey_id = s.id) as photo_count from surveys s order by updated_at desc limit 500`),

    getSurvey: async id => one(await sql`select * from surveys where id = ${id}`),

    async createSurvey({ id, doc, meta, actor }) {
      return one(await sql`
        insert into surveys (id, doc, sro, customer, store_no, city, deadline_date, created_by, updated_by)
        values (${id}, ${JSON.stringify(doc)}::jsonb, ${meta.sro}, ${meta.customer}, ${meta.storeNo}, ${meta.city}, ${meta.deadlineDate}, ${actor}, ${actor})
        on conflict (id) do nothing
        returning id, version, status`);
    },

    // Conditional on version and status, in one statement. Returns
    // { ok:true, version } or { ok:false, current } (current null = not found).
    // keepReview: an installer save can't change Ben's review notes or fix list.
    async saveDoc({ id, doc, meta, baseVersion, actor, statuses, keepReview }) {
      const updated = one(await sql`
        update surveys set
          doc = case when ${keepReview}::boolean
            then ${JSON.stringify(doc)}::jsonb || jsonb_build_object(
              'reviewNotes', coalesce(doc->'reviewNotes', '""'::jsonb),
              'fixList', coalesce(doc->'fixList', '""'::jsonb))
            else ${JSON.stringify(doc)}::jsonb end,
          version = version + 1,
          sro = ${meta.sro}, customer = ${meta.customer}, store_no = ${meta.storeNo}, city = ${meta.city},
          deadline_date = ${meta.deadlineDate}, updated_by = ${actor}, updated_at = now()
        where id = ${id} and version = ${baseVersion} and status = any(${statuses})
        returning version`);
      if (updated) return { ok: true, version: updated.version };
      return { ok: false, current: one(await sql`select version, status from surveys where id = ${id}`) };
    },

    async setStatus({ id, from, to, actor }) {
      return one(await sql`
        update surveys set status = ${to}, version = version + 1, updated_by = ${actor}, updated_at = now(),
          submitted_at = case when ${to} = 'submitted' then now() else submitted_at end,
          approved_at  = case when ${to} = 'approved' then now() when ${to} = 'changes' then null else approved_at end
        where id = ${id} and status = any(${from})
        returning id, version, status`);
    },

    deleteSurvey: id => sql`delete from surveys where id = ${id}`,

    listPhotos: surveyId => sql`select id, box_id, shot, seq, caption, note, w, h, bytes, taken_at, uploaded_at from photos where survey_id = ${surveyId} order by box_id, shot, seq`,
    getPhoto: async id => one(await sql`select * from photos where id = ${id}`),
    photoKeys: async surveyId => (await sql`select r2_key from photos where survey_id = ${surveyId}`).map(r => r.r2_key),

    async upsertPhoto(p) {
      return one(await sql`
        insert into photos (id, survey_id, box_id, shot, seq, caption, note, w, h, bytes, taken_at, r2_key, uploaded_by)
        values (${p.id}, ${p.survey_id}, ${p.box_id}, ${p.shot}, ${p.seq}, ${p.caption}, ${p.note}, ${p.w}, ${p.h}, ${p.bytes}, ${p.taken_at}, ${p.r2_key}, ${p.uploaded_by})
        on conflict (id) do update set box_id = excluded.box_id, shot = excluded.shot, seq = excluded.seq,
          caption = excluded.caption, note = excluded.note, w = excluded.w, h = excluded.h, bytes = excluded.bytes,
          taken_at = excluded.taken_at, uploaded_by = excluded.uploaded_by, uploaded_at = now()
        where photos.survey_id = excluded.survey_id
        returning id`);
    },
    deletePhoto: async (id, surveyId) => one(await sql`delete from photos where id = ${id} and survey_id = ${surveyId} returning r2_key`),

    async createLink(r) {
      await sql`insert into links (id, survey_id, token_hash, pin_hash, label, created_by, expires_at)
        values (${r.id}, ${r.survey_id}, ${r.token_hash}, ${r.pin_hash}, ${r.label}, ${r.created_by}, ${r.expires_at})`;
    },
    listLinks: surveyId => sql`select id, label, created_by, created_at, expires_at, revoked_at, failed_pins, locked_at, last_used_at from links where survey_id = ${surveyId} order by created_at desc`,
    findLinkByTokenHash: async h => one(await sql`select * from links where token_hash = ${h}`),
    revokeLink: async (id, surveyId) => one(await sql`update links set revoked_at = coalesce(revoked_at, now()) where id = ${id} and survey_id = ${surveyId} returning id`),

    // Atomic, so parallel wrong guesses can't slip past the limit.
    async recordPinFailure(id, max) {
      const r = one(await sql`update links set failed_pins = failed_pins + 1,
          locked_at = case when failed_pins + 1 >= ${max} then coalesce(locked_at, now()) else locked_at end
        where id = ${id} returning failed_pins`);
      return r ? r.failed_pins : max;
    },
    // Atomic too: resets the count only if the link is still usable; null means it isn't.
    claimLinkUse: async (id, max) => one(await sql`update links set failed_pins = 0, last_used_at = now()
        where id = ${id} and locked_at is null and failed_pins < ${max} and revoked_at is null returning id`),

    dueForPurge: (cutoff, limit) => sql`select id from surveys where approved_at < ${cutoff.toISOString()} and photos_purged_at is null order by approved_at limit ${limit}`,
    async markPurged(id) {
      await sql`delete from photos where survey_id = ${id}`;
      await sql`update surveys set photos_purged_at = now() where id = ${id}`;
    },

    logEvent: ({ surveyId, actor, action, detail }) =>
      sql`insert into events (survey_id, actor, action, detail) values (${surveyId ?? null}, ${actor}, ${action}, ${detail ? JSON.stringify(detail) : null}::jsonb)`,
    listEvents: surveyId => sql`select at, actor, action, detail from events where survey_id = ${surveyId} order by at desc limit 200`,
  };
}
