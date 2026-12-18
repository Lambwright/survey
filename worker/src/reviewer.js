// Ben's routes (/r/*). Every handler has ctx.auth.actor (admin or reviewer).

import { json, fail, readJson } from "./http.js";
import { cleanDoc, present, isId } from "./doc.js";
import { mintLink, defaultExpiry, clampExpiry, linkState } from "./links.js";
import { purgeDue } from "./purge.js";

const who = ctx => ctx.auth.actor.username;
const EDITABLE = ["draft", "submitted", "changes"];

export const me = ctx => json({ user: ctx.auth.actor });

export async function listSurveys(ctx) {
  ctx.executionCtx.waitUntil(purgeDue(ctx.env, ctx.store).catch(e => console.log("purge failed:", e.message)));
  return json({ surveys: await ctx.store.listSurveys() });
}

export async function createSurvey(ctx) {
  const r = await readJson(ctx.request);
  if (!r.ok) return r.res;
  const id = r.body?.id;
  if (!isId(id)) return fail(400, "bad_id");
  const c = cleanDoc(r.body, id);
  if (!c.ok) return fail(400, c.error);
  const row = await ctx.store.createSurvey({ id, doc: c.doc, meta: c.meta, actor: who(ctx) });
  if (!row) return fail(409, "already_exists");
  await ctx.store.logEvent({ surveyId: id, actor: who(ctx), action: "created" });
  return json(row, 201);
}

async function loadSurvey(ctx) {
  const row = isId(ctx.params.id) ? await ctx.store.getSurvey(ctx.params.id) : null;
  return row;
}

export async function getSurvey(ctx) {
  const row = await loadSurvey(ctx);
  if (!row) return fail(404, "survey_not_found");
  const [photos, links] = await Promise.all([ctx.store.listPhotos(row.id), ctx.store.listLinks(row.id)]);
  return json({ ...present(row), photos, links: links.map(l => ({ ...l, state: linkState({ ...l, pin_hash: "" }) })), photosPurgedAt: row.photos_purged_at });
}

// Body: { baseVersion, doc }
export async function saveSurvey(ctx) {
  const r = await readJson(ctx.request);
  if (!r.ok) return r.res;
  const c = cleanDoc(r.body?.doc, ctx.params.id);
  if (!c.ok) return fail(400, c.error);
  if (!Number.isInteger(r.body.baseVersion)) return fail(400, "baseVersion_required");
  const res = await ctx.store.saveDoc({ id: ctx.params.id, doc: c.doc, meta: c.meta, baseVersion: r.body.baseVersion, actor: who(ctx), statuses: EDITABLE, keepReview: false });
  if (res.ok) return json({ version: res.version });
  if (!res.current) return fail(404, "survey_not_found");
  if (res.current.status === "approved") return fail(423, "approved_read_only", { current: res.current });
  return fail(409, "version_conflict", { current: res.current });
}

// Body: { to: 'changes' | 'approved' }. Reopening an approved survey is admin only.
export async function setStatus(ctx) {
  const r = await readJson(ctx.request);
  if (!r.ok) return r.res;
  const to = r.body?.to;
  const from = { changes: ["submitted", "approved"], approved: ["submitted", "changes", "draft"] }[to];
  if (!from) return fail(400, "bad_status");
  if (to === "changes" && ctx.auth.actor.role !== "admin") from.splice(from.indexOf("approved"), 1);
  const row = await ctx.store.setStatus({ id: ctx.params.id, from, to, actor: who(ctx) });
  if (!row) return fail(409, "status_not_allowed");
  await ctx.store.logEvent({ surveyId: ctx.params.id, actor: who(ctx), action: `status_${to}` });
  return json(row);
}

// Body: { label?, expiresAt? }. Returns the URL and PIN once; only hashes are kept.
export async function createLink(ctx) {
  const r = await readJson(ctx.request);
  if (!r.ok) return r.res;
  const row = await loadSurvey(ctx);
  if (!row) return fail(404, "survey_not_found");
  if (row.status === "approved") return fail(423, "approved_read_only");
  if (!ctx.env.PIN_PEPPER) return fail(500, "server_not_configured");
  // From the doc's own YYYY-MM-DD: Neon hands the date column back as a Date object.
  let expiresAt = defaultExpiry(row.doc?.deadlineDate || "");
  if (r.body?.expiresAt) {
    expiresAt = clampExpiry(r.body.expiresAt);
    if (!expiresAt) return fail(400, "bad_expiry");
  }
  const m = await mintLink(ctx.env, { surveyId: row.id, label: r.body?.label, expiresAt, actor: who(ctx) });
  await ctx.store.createLink(m.row);
  await ctx.store.logEvent({ surveyId: row.id, actor: who(ctx), action: "link_created", detail: { linkId: m.row.id, label: m.row.label, expiresAt: m.row.expires_at } });
  return json({ id: m.row.id, url: `${ctx.env.APP_URL}#/i/${m.token}`, pin: m.pin, expiresAt: m.row.expires_at }, 201);
}

export async function revokeLink(ctx) {
  const ok = await ctx.store.revokeLink(ctx.params.linkId, ctx.params.id);
  if (!ok) return fail(404, "link_not_found");
  await ctx.store.logEvent({ surveyId: ctx.params.id, actor: who(ctx), action: "link_revoked", detail: { linkId: ctx.params.linkId } });
  return json({ ok: true });
}

// Admin only. Removes the survey, its links and photo records, and its photos in R2.
// The audit trail keeps a "deleted" event.
export async function deleteSurvey(ctx) {
  const row = await loadSurvey(ctx);
  if (!row) return fail(404, "survey_not_found");
  const keys = await ctx.store.photoKeys(row.id);
  for (let i = 0; i < keys.length; i += 1000) await ctx.env.PHOTOS.delete(keys.slice(i, i + 1000));
  await ctx.store.deleteSurvey(row.id);
  await ctx.store.logEvent({ surveyId: row.id, actor: who(ctx), action: "deleted", detail: { sro: row.sro, status: row.status, photos: keys.length } });
  return json({ ok: true, photosDeleted: keys.length });
}

export const listEvents = async ctx => json({ events: await ctx.store.listEvents(ctx.params.id) });
