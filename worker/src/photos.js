// Photo bytes in R2 (private). Key: s/<surveyId>/<photoId>.jpg

import { fail, json } from "./http.js";
import { isId, parsePhotoMeta } from "./doc.js";

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const photoKey = (surveyId, photoId) => `s/${surveyId}/${photoId}.jpg`;

export async function putPhoto(ctx, surveyId, actor) {
  const { request, env, store, params } = ctx;
  if (!isId(params.photoId)) return fail(400, "bad_photo_id");
  if ((request.headers.get("Content-Type") || "") !== "image/jpeg") return fail(415, "jpeg_only");
  const meta = parsePhotoMeta(request.headers.get("X-Photo-Meta"));
  if (!meta) return fail(400, "bad_photo_meta");
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_PHOTO_BYTES) return fail(413, "too_large", { limit: MAX_PHOTO_BYTES });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_PHOTO_BYTES) return fail(413, "too_large", { limit: MAX_PHOTO_BYTES });
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return fail(415, "not_a_jpeg");

  const existing = await store.getPhoto(params.photoId);
  if (existing && existing.survey_id !== surveyId) return fail(409, "photo_id_taken");

  const key = photoKey(surveyId, params.photoId);
  await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } });
  await store.upsertPhoto({ id: params.photoId, survey_id: surveyId, ...meta, bytes: bytes.length, r2_key: key, uploaded_by: actor });
  return json({ ok: true, id: params.photoId, bytes: bytes.length });
}

export async function getPhoto(ctx, surveyId) {
  const p = await ctx.store.getPhoto(ctx.params.photoId);
  if (!p || (surveyId && p.survey_id !== surveyId)) return fail(404, "photo_not_found");
  const obj = await ctx.env.PHOTOS.get(p.r2_key);
  if (!obj) return fail(404, "photo_not_found");
  return new Response(obj.body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}

export async function deletePhoto(ctx, surveyId, actor) {
  const gone = await ctx.store.deletePhoto(ctx.params.photoId, surveyId);
  if (!gone) return fail(404, "photo_not_found");
  await ctx.env.PHOTOS.delete(gone.r2_key);
  await ctx.store.logEvent({ surveyId, actor, action: "photo_deleted", detail: { photoId: ctx.params.photoId } });
  return json({ ok: true });
}
