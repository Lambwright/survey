// survey-worker: sync + review backend for SURVEY.
//
//   GET    /health                              no auth
// Ben (Einbau ID, appRoles.SURVEY admin|reviewer):
//   GET    /r/me
//   GET    /r/surveys                           list (+ background photo purge)
//   POST   /r/surveys                           create from the app's job object
//   GET    /r/surveys/:id                       doc, photos, links
//   PUT    /r/surveys/:id                       { baseVersion, doc }
//   POST   /r/surveys/:id/status                { to: changes|approved }
//   POST   /r/surveys/:id/links                 { label?, expiresAt? } -> url + PIN, shown once
//   POST   /r/surveys/:id/links/:linkId/revoke
//   GET    /r/surveys/:id/events                audit trail
//   DELETE /r/surveys/:id                       admin only: survey, links, photos (R2 too)
//   GET    /r/photos/:photoId                   JPEG
//   POST   /r/intake/read                       { files } -> proposed job details; saves nothing
// Installer (X-Survey-Link + X-Survey-Pin, scoped to one survey):
//   GET    /i/survey
//   PUT    /i/survey                            { baseVersion, doc }
//   POST   /i/survey/submit
//   PUT    /i/photos/:photoId                   image/jpeg, X-Photo-Meta
//   GET    /i/photos/:photoId
//   DELETE /i/photos/:photoId
//
// Secrets: DATABASE_URL, PIN_PEPPER, ANTHROPIC_API_KEY (intake only), AUTH_SERVICE_KEY (optional)

import { json, fail, preflight, withCors } from "./http.js";
import { makeRouter } from "./router.js";
import { neonStore } from "./store.js";
import * as R from "./reviewer.js";
import * as I from "./installer.js";
import { readRequest } from "./intake.js";
import { putPhoto, getPhoto, deletePhoto } from "./photos.js";

const ANY = { roles: ["reviewer"] }; // admin always passes
const INST = { installer: true };

export const router = makeRouter();
router.get("/health", {}, () => json({ ok: true, app: "survey-worker" }));

router.get("/r/me", ANY, R.me);
router.get("/r/surveys", ANY, R.listSurveys);
router.post("/r/surveys", ANY, R.createSurvey);
router.get("/r/surveys/:id", ANY, R.getSurvey);
router.put("/r/surveys/:id", ANY, R.saveSurvey);
router.post("/r/surveys/:id/status", ANY, R.setStatus);
router.post("/r/surveys/:id/links", ANY, R.createLink);
router.post("/r/surveys/:id/links/:linkId/revoke", ANY, R.revokeLink);
router.get("/r/surveys/:id/events", ANY, R.listEvents);
router.delete("/r/surveys/:id", { roles: ["admin"] }, R.deleteSurvey);
router.post("/r/intake/read", ANY, ctx => readRequest(ctx));
router.get("/r/photos/:photoId", ANY, ctx => getPhoto(ctx, null));

router.get("/i/survey", INST, I.getMine);
router.put("/i/survey", INST, I.saveMine);
router.post("/i/survey/submit", INST, I.submitMine);
router.get("/i/photos/:photoId", INST, ctx => getPhoto(ctx, ctx.link.survey_id));
router.put("/i/photos/:photoId", INST, async ctx =>
  (await I.canWrite(ctx)) ? putPhoto(ctx, ctx.link.survey_id, `link:${ctx.link.id}`) : fail(423, "read_only"));
router.delete("/i/photos/:photoId", INST, async ctx =>
  (await I.canWrite(ctx)) ? deletePhoto(ctx, ctx.link.survey_id, `link:${ctx.link.id}`) : fail(423, "read_only"));

export function handle(request, env, executionCtx, store) {
  if (request.method === "OPTIONS") return Promise.resolve(preflight(request, env));
  return router.handle(request, env, executionCtx, store).then(res => withCors(res, request, env));
}

export default {
  fetch: (request, env, executionCtx) => handle(request, env, executionCtx, neonStore(env)),
};
