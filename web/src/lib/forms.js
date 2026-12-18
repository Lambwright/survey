// KPS blank forms. They're KPS's property, so they're not published with the app:
// Ben loads them once on his review computer and this browser keeps them.
// Installers never build the package, so phones don't need them.
import { PDFDocument } from 'pdf-lib';
import { getFile, putFile } from './db.js';

export const FORMS = [
  { name: 'scope-form.pdf', label: 'Remodel Scope Form', field: 'STORE' },
  { name: 'door-info-sheet.pdf', label: 'Door Info Sheet', field: 'curbInterior' },
];
const BASE = import.meta.env?.BASE_URL ?? '/';

// Which form is this PDF? Looks for a field only that form has.
export async function identifyForm(bytes) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const names = new Set(doc.getForm().getFields().map(f => f.getName()));
  return FORMS.find(f => names.has(f.field)) || null;
}

// Loads any number of picked PDFs; returns what was stored and what wasn't recognised.
export async function loadForms(files) {
  const stored = [], unknown = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let form = null;
    try { form = await identifyForm(bytes); } catch { /* not a PDF */ }
    if (!form) { unknown.push(file.name); continue; }
    await putFile({ name: form.name, bytes, from: file.name, loadedAt: new Date().toISOString() });
    stored.push(form.label);
  }
  return { stored, unknown };
}

export async function formsStatus() {
  return Promise.all(FORMS.map(async f => ({ ...f, loaded: !!(await getFile(f.name)) })));
}

// For buildPackage: this browser's copy, else a file served next to the app
// (only exists in local dev, from the git-ignored web/public/forms/).
export async function fetchTemplate(name) {
  const f = await getFile(name);
  if (f) return f.bytes;
  const r = await fetch(`${BASE}forms/${name}`).catch(() => null);
  if (r?.ok && (r.headers.get('Content-Type') || '').includes('pdf')) return r.arrayBuffer();
  const label = FORMS.find(x => x.name === name)?.label || name;
  throw new Error(`The KPS ${label} isn't loaded on this computer. Use "Load KPS blank forms" first.`);
}
