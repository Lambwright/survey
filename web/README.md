# SURVEY web app (Phase 1, local build)

Installer PWA + Ben's review screen in one React + Vite app. Surveys and photos are saved in the browser's IndexedDB first and synced with `survey-worker` (https://survey-worker.ben-a90.workers.dev) when there's signal. Not hosted yet (GitHub Pages waits for Ben's approval); `npm run dev` proxies /r/, /i/ and /auth/ to the live workers.

```
npm install
npm run dev     # http://localhost:5179/survey/
npm test        # dims, checks, deadline, sync, package replay (replay needs the private samples)
npm run lint
npm run build
```

## What's here

| Area | File |
|---|---|
| Tape-style entry, stored as integer sixteenths | `src/lib/dims.js` |
| Data model, shot list (KPS order + Door Info Sheet items 1-7) | `src/lib/model.js` |
| Checks shared by phone and review (block / warn, overrides with reason) | `src/lib/checks.js` |
| Deadline: 3 pm Central less Ben's buffer, shown in store time | `src/lib/deadline.js` |
| IndexedDB, export/import survey file | `src/lib/db.js` |
| Photos at 2560 px, JPEG 0.85 | `src/lib/photo.js` |
| Package PDF (cover, Scope Forms, Door Info Sheets, lineup tables, drawings, photos, signed SRO) | `src/lib/pkg.js` |
| Markup layer: pen, line, arrow, text, eraser on a grid or a photo | `src/components/Sketch.jsx` |
| Worker + auth calls; installer link/PIN kept per survey | `src/lib/api.js` |
| Sync engine: version-checked push, photo queue, pull, conflicts | `src/lib/sync.js` (+ `appSync.js` for when it runs) |
| Sign-in, PIN screen, sync bar, conflict banner, links card, server list | `src/components/SyncUI.jsx` |

## New survey from KPS's documents

On the home screen, a signed-in reviewer drops everything KPS sent (PDFs, pictures, .xlsx, or a .zip of them) and can paste the email text. The files go to `POST /r/intake/read` on survey-worker, where Claude proposes the job details and box list. The check screen (`src/components/Intake.jsx`) shows them beside the originals; nothing is saved until **Create survey**. Excel files are turned into text in the browser (`src/lib/xlsx.js`). Not kept: the documents themselves. Not supported: .msg / .eml files.

## KPS form templates

They're KPS's property (the footer says so), so they are **not** published with the app. On the Review & package tab, Ben clicks **Load KPS blank forms** once and picks the two PDFs; the browser keeps them (`src/lib/forms.js`, IndexedDB `files`). Installers never build the package. For local dev and the replay test, copies can sit in `public/forms/` (git-ignored).

## Known gaps (Phase 1 still to do)

- Photos taken on Ben's computer stay there: the worker only accepts photos from installer links.
- A second installer phone on the same survey gets the survey but not photos taken on the first phone.
- Workbook fill (end of Phase 1, per Ben).
- Real-phone offline test (needs hosting approval).
- More package replays from the private samples (one runs today in `src/lib/pkg.test.js`).
