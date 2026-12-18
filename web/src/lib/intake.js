// New survey from the documents KPS sends: get files ready for the reader (survey-worker
// /r/intake/read), and turn the checked answer into a survey.
import { newJob, newBox } from './model.js';
import { xlsxText } from './xlsx.js';

export const MAX_FILES = 20;
export const MAX_MB = 12;
const EXT = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const extOf = name => name.toLowerCase().split('.').pop();

export const FIELD_LABELS = [
  ['sro', 'SRO #'], ['kpsRef', 'KPS job ref.'], ['customer', 'Customer'], ['storeNo', 'Store #'],
  ['address', 'Store address'], ['city', 'City'], ['province', 'Province'], ['deadlineDate', 'Due to KPS'],
  ['kpsContact', 'KPS contact'], ['storeContact', 'Store contact'], ['storeContactPhone', 'Store contact phone'],
];
export const DOC_LABELS = { sro: 'SRO', plan: 'Plan', worksheet: 'Worksheet', email: 'Email', blank_form: 'Blank form', instructions: 'Instructions', photos: 'Photos', other: 'Other' };

// -> { name, kind: 'file'|'text', type, size, blob?, text? }, or throws a message for the person.
export async function prepareFile(file) {
  const ext = extOf(file.name);
  if (EXT[ext]) return { name: file.name, kind: 'file', type: EXT[ext], size: file.size, blob: new Blob([file], { type: EXT[ext] }) };
  if (ext === 'xlsx' || ext === 'xlsm') {
    try { const text = await xlsxText(await file.arrayBuffer()); return { name: file.name, kind: 'text', size: 0, text }; }
    catch { throw new Error(`${file.name}: couldn't open this Excel file.`); }
  }
  if (ext === 'txt') return { name: file.name, kind: 'text', size: 0, text: await file.text() };
  if (ext === 'msg' || ext === 'eml') throw new Error(`${file.name}: emails can't be dropped in yet. Paste its text into the email box, and drop its attachments.`);
  throw new Error(`${file.name}: not a PDF, picture or Excel (.xlsx) file.`);
}

async function base64(blob) {
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function requestBody(docs) {
  return { files: await Promise.all(docs.map(async d => (d.kind === 'text' ? { name: d.name, text: d.text } : { name: d.name, type: d.type, data: await base64(d.blob) }))) };
}

// The checked form -> a new survey. Survey date stays blank (nobody has been on site yet), and so does every measurement.
export function jobFromIntake(values, boxes) {
  const job = newJob();
  for (const [k] of FIELD_LABELS) job[k] = (values[k] || '').trim();
  job.surveyDate = '';
  job.boxes = boxes.map((b, i) => ({ ...newBox(i + 1), name: b.name.trim() || `Box ${i + 1}`, kpsType: b.kpsType, notes: b.notes.trim() }));
  if (!job.boxes.length) job.boxes = [newBox(1)];
  return job;
}

const key = s => String(s || '').toUpperCase().replace(/^S?0*/, '');
export const sameSro = (list, sro) => (key(sro) ? list.find(s => key(s.sro) === key(sro)) : undefined);
