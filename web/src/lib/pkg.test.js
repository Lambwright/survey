// Package replay: builds a real job's package from survey data with the real KPS forms.
// Needs samples/ and web/public/forms/ (both git-ignored); skipped when they're absent.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { buildPackage } from './pkg.js';
import { runChecks } from './checks.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
// The first samples/<job>/fixture.mjs found (private, git-ignored).
const SAMPLES = path.join(ROOT, 'samples');
const JOB = fs.existsSync(SAMPLES) ? fs.readdirSync(SAMPLES).map(d => path.join(SAMPLES, d)).find(d => fs.existsSync(path.join(d, 'fixture.mjs'))) : null;
const FIX = JOB && path.join(JOB, 'fixture.mjs');
const FORMS = path.join(ROOT, 'web/public/forms');
const ready = !!FIX && fs.existsSync(path.join(FORMS, 'scope-form.pdf'));

describe.skipIf(!ready)('package replay: private sample job', () => {
  it('builds a PDF with forms, tables and photos, and the checks catch the known conflicts', async () => {
    const fx = await import(FIX);
    const { job, photos } = (fx.default || Object.values(fx)[0])();
    const withBlobs = photos.map(p => ({ ...p, blob: new Blob([fs.readFileSync(p.file)], { type: 'image/jpeg' }) }));
    const r = await buildPackage(job, withBlobs, { fetchTemplate: n => fs.readFileSync(path.join(FORMS, n)) });
    const out = path.join(JOB, 'APP REPLAY - package.pdf');
    fs.writeFileSync(out, r.bytes);
    const doc = await PDFDocument.load(r.bytes);
    // cover + 2 scope forms + 4 door sheets + 1 lineup sheet + 1 lineup table + 2 drawings + photo pages
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(12);
    expect(r.filename.startsWith(`SRO ${job.sro} - `) && r.filename.endsWith(' - Survey Report.pdf')).toBe(true);

    const msgs = runChecks(job, withBlobs).map(c => c.msg).join('\n');
    expect(msgs).toMatch(/Reach-in glass doors: pieces add up to 564", but opening 566 1\/2"/);
    expect(msgs).toMatch(/Dairy Cooler: interior width not measured/);
    expect(msgs).toMatch(/jamb guard condition/);
    expect(msgs).toMatch(/Produce Cooler: photo missing: Exterior: entrance/);
    expect(msgs).toMatch(/interior width 208.42" rounded to 208 7\/16"/);
  }, 60000);
});
