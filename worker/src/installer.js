// Installer routes (/i/*). ctx.link is the checked link (see links.js); every
// handler is scoped to ctx.link.survey_id. Installers can save and upload in
// draft or changes, submit, and nothing else.

import { json, fail, readJson } from "./http.js";
import { cleanDoc, present } from "./doc.js";

const INSTALLER_EDITABLE = ["draft", "changes"];
const who = ctx => `link:${ctx.link.id}`;

export async function getMine(ctx) {
  const row = await ctx.store.getSurvey(ctx.link.survey_id);
  if (!row) return fail(404, "survey_not_found");
  const photos = await ctx.store.listPhotos(row.id);
  const out = present(row);
  delete out.doc.reviewNotes; // Ben's private notes; saveMine keeps the server's copy
  return json({ ...out, photos: photos.map(p => ({ id: p.id, bytes: p.bytes })), readOnly: !INSTALLER_EDITABLE.includes(row.status), expiresAt: ctx.link.expires_at });
}

export async function saveMine(ctx) {
  const r = await readJson(ctx.request);
  if (!r.ok) return r.res;
  const id = ctx.link.survey_id;
  const c = cleanDoc(r.body?.doc, id);
  if (!c.ok) return fail(400, c.error);
  if (!Number.isInteger(r.body.baseVersion)) return fail(400, "baseVersion_required");
  const res = await ctx.store.saveDoc({ id, doc: c.doc, meta: c.meta, baseVersion: r.body.baseVersion, actor: who(ctx), statuses: INSTALLER_EDITABLE, keepReview: true });
  if (res.ok) return json({ version: res.version });
  if (!res.current) return fail(404, "survey_not_found");
  if (!INSTALLER_EDITABLE.includes(res.current.status)) return fail(423, "read_only", { current: res.current });
  return fail(409, "version_conflict", { current: res.current });
}

export async function submitMine(ctx) {
  const row = await ctx.store.setStatus({ id: ctx.link.survey_id, from: INSTALLER_EDITABLE, to: "submitted", actor: who(ctx) });
  if (!row) return fail(409, "status_not_allowed");
  await ctx.store.logEvent({ surveyId: ctx.link.survey_id, actor: who(ctx), action: "submitted", detail: { label: ctx.link.label } });
  return json(row);
}

// Photo writes are only open while the installer can edit.
export async function canWrite(ctx) {
  const row = await ctx.store.getSurvey(ctx.link.survey_id);
  return row && INSTALLER_EDITABLE.includes(row.status);
}
