# survey-worker

Sync + review backend for SURVEY. Live at https://survey-worker.ben-a90.workers.dev (Neon project `survey`, private R2 bucket `survey-photos`). See `../SERVER-PLAN.md`.

```
npm install
npm test     # helpers + every route, against in-memory fakes of Neon, R2 and auth-worker
npm run lint
```

Routes are listed at the top of `src/index.js`.

- `/r/*`: Ben. Einbau ID via the `AUTH_WORKER` binding; role from `appRoles.SURVEY` (`admin` | `reviewer`). Only admin can reopen an approved survey.
- `/i/*`: installer. Headers `X-Survey-Link` (token from the link's `#/i/<token>`) and `X-Survey-Pin`. Scoped to one survey. 5 wrong PINs in a row lock the link. Default expiry: KPS deadline + 7 days (30 days if no deadline; 90 max).
- Saves send `{ baseVersion, doc }`; an older version gets 409 with the current version. Approved surveys are read-only (423). An installer save can't change `reviewNotes` / `fixList`.
- Photos: `PUT /i/photos/<id>` with `Content-Type: image/jpeg` and `X-Photo-Meta` (URI-encoded JSON: boxId, shot, seq, caption, note, w, h, takenAt). Idempotent, so the phone's queue can retry. 15 MB cap.
- Photo deletion: 90 days after approval, run in the background when Ben opens the job list (2 surveys per call). R2 lifecycle rule (180 days) is the backstop.

## Not tested yet

`src/store.js` (the SQL) is only covered through its in-memory twin `test/memstore.js`. Before going live, run the routes against a Neon **branch** with `wrangler dev`.

## Secrets (`wrangler secret put`, never in files)

- `ANTHROPIC_API_KEY`: reads KPS's request documents (`src/intake.js`). Without it only that route is off (503). The route stores nothing and logs only error types. Claude is told never to report measurements, and the app never puts anything from it in a measurement field.

`DATABASE_URL`, `PIN_PEPPER`, and optionally `AUTH_SERVICE_KEY` (reports refusals to auth-worker's Security tab).
