# SURVEY server side: proposal for Ben (2026-12-03)

Steps 1-3 are done (local code; Neon project + schema; R2 bucket survey-photos). survey-worker is deployed (step 5). Each numbered step runs only after Ben approves it.

## Access

- **Cloudflare:** wrangler on this PC is logged in to Ben's account (OAuth). I can create the Worker and deploy, with approval. Its scopes don't list R2, so creating the bucket from the CLI may fail. If it does, Ben creates it in the dashboard (one click) or re-runs `wrangler login`.
- **Neon:** no access from here: no CLI, no API key, and I'd rather keep it that way. Any Neon tool I could use would print the connection string (a secret) into this session. Ben creates the project in the Neon console and pastes the string straight into `wrangler secret put`, so I never see it.

## Shape

- `survey/worker`: plain JS Worker, same layout as `HANDOFF/worker` (`router.js`, `auth.js`, `db.js`, `http.js`, vitest).
- **Ben's routes** (`/r/*`): Einbau ID through the `AUTH_WORKER` service binding, role from `appRoles.SURVEY` (`admin` / `reviewer`; anything else denied).
- **Installer routes** (`/i/*`): link + PIN. The token travels in the URL fragment; the database stores only a hash of the token and a hash of the PIN (peppered). 5 wrong PINs lock the link. The link expires at the SRO end date + 7 days, and Ben can revoke it. Once approved, the survey is read-only.
- **Storage:**
  - Neon project `survey`.
  - **Recommendation: one JSON document per survey** (the same object the app already uses) with a version number, rather than separate tables per box/door/lineup. It's simpler, the offline phone sends the whole thing, and the version number catches two devices overwriting each other.
  - Tables: `surveys`, `photos`, `links`, `events` (audit trail).
- **Photos:** private R2 bucket `survey-photos`, uploaded one at a time from the phone's queue and read back only through authed routes.
- **90-day deletion with no cron** (the account is at its cron cap): an R2 lifecycle rule deletes every photo 180 days after upload as a backstop. The Worker also deletes a survey's photos when Ben opens the job list and the survey is more than 90 days past release.
- **No Procore, no NetSuite, no Claude** in this phase.

## Steps for approval

| # | Step | Who |
|---|---|---|
| 1 | ✅ Done 2026-12-03: `worker/` written locally (schema.sql, routes, 19 tests). Nothing created or deployed. | Claude |
| 2 | ✅ Done 2026-12-04 (Ben). Create Neon project `survey` (same region as handoff). Run `schema.sql` in Neon's SQL editor. | Ben |
| 3 | ✅ Done 2026-12-04: bucket created, private (no r2.dev URL, no custom domain), rule delete-after-180-days. Create R2 bucket `survey-photos` (private) + 180-day lifecycle rule. | Claude via wrangler, or Ben if R2 scope is missing |
| 4 | ✅ Done 2026-12-04: DATABASE_URL (Ben), PIN_PEPPER (generated, never shown). Placeholder survey-worker created to hold them. Secrets: `DATABASE_URL` (Ben pastes it in his terminal), `PIN_PEPPER` (random, generated and piped straight into wrangler, never displayed). | Ben + Claude |
| 5 | ✅ Done 2026-12-04: live at https://survey-worker.ben-a90.workers.dev (preview URLs off). Smoke-tested: health, auth refusals, CORS, a Neon lookup. 2026-12-04: end-to-end test with Ben signed in passed; fixed link expiry (deadline + 7) and added admin DELETE /r/surveys/:id, redeployed; test survey deleted. First deploy of `survey-worker` (workers.dev, no custom domain). Production immediately, as with every Einbau worker. | Claude, after approval |
| 6 | ✅ Done 2026-12-04 by the AUTH session: SURVEY live in the matrix (admin/reviewer; every job role no_access for now, Super Admin = admin). Switcher link added in TALLY, PUNCH, SCOUT, INTAKE, HANDOFF, LEDGER; CRM waiting on Ben. HELM role matrix: add `SURVEY` with `admin` / `reviewer`. That's a change in the HELM repo. | Separate approval |
| 7 | GitHub repo `Lambwright/survey` + Pages for the web app (decide about the KPS form templates first). | Separate approval |

## Step 7 plan: GitHub repo + Pages (proposed 2026-12-04, nothing done yet)

**Why care:** the other suite repos are public (Pages on this GitHub plan needs a public repo), so `Lambwright/survey` would be public too. Anything committed is readable by anyone.

**Keep out of the repo** (git-ignored, stay on this PC):
- `samples/` (already ignored): real jobs, photos, KPS forms.
- `spike/`: prototypes; the report builder has a KPS contact's and an installer's names and a KPS job ref.
- `PLAN.md`, `PHASE-0-REPORT.md`, `Survey-App-Handoff-Prompt-v1.md`: planning notes with real SROs, stores and names. Move to a git-ignored `notes/` folder.
- `web/public/forms/` (already ignored): KPS's blank forms.

**Scrub before the first commit:** form placeholders and test data that use real SROs, store numbers and cities become made-up values. The package replay test keeps working from `samples/` and skips when that folder isn't there.

**KPS forms: recommend they stay off the public site.** The form footer says it's KPS's exclusive property and unauthorised use is prohibited. Instead: on the review screen, Ben loads the two blank PDFs once and they're kept in that browser. Installers never build the package, so their phones don't need them. Small code change.

**Steps (each waits for Ben's yes):**
1. Claude: scrub, move notes, ignore list, forms-load-once, Pages workflow (copy of HANDOFF's `pages.yml`, builds `web/`). Local only. Then a full scan of what would be committed, shown to Ben.
2. Claude: `git init` and first commit (Ben approves the file list).
3. Ben: create the empty public repo `Lambwright/survey` on github.com (no `gh` CLI on this PC), then Settings → Pages → Source: GitHub Actions.
4. Claude: push `main` (Ben approves). The workflow publishes https://lambwright.github.io/survey/ and the switcher links in the other apps stop 404ing.
5. Check: the site loads, sign-in works, an installer link opens on a real phone, then airplane mode, edit, photo, back online, synced.
