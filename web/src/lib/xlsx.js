// Text of an Excel workbook, for reading KPS's survey worksheet: "Sheet: NAME" then "A1: value" lines.
// .xlsx is a zip of XML files.
import { zipEntries } from './unzip.js';

const ENT = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const plain = s => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m));
const attr = (tag, name) => plain(tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '');
const texts = xml => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => plain(m[1])).join('');

export async function xlsxText(buf) {
  const files = new Map(zipEntries(buf).map(e => [e.name, e]));
  const read = async name => (files.has(name) ? (await files.get(name).blob()).text() : '');
  const book = await read('xl/workbook.xml');
  if (!book) throw new Error('Not an Excel file');
  const rels = new Map([...(await read('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s[^>]*>/g)].map(m => [attr(m[0], 'Id'), attr(m[0], 'Target')]));
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  const out = [];
  for (const [tag] of book.matchAll(/<sheet\s[^>]*>/g)) {
    const target = rels.get(attr(tag, 'r:id')) || '';
    const xml = await read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    out.push(`Sheet: ${attr(tag, 'name')}`);
    for (const [, open, body] of xml.matchAll(/<c(\s[^>]*[^/])>([\s\S]*?)<\/c>/g)) {
      const val = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const type = attr(open, 't');
      const text = type === 's' ? shared[+val] : type === 'inlineStr' ? texts(body) : val != null ? plain(val) : '';
      if (text?.trim()) out.push(`${attr(open, 'r')}: ${text.replace(/\s+/g, ' ').trim()}`);
    }
  }
  return out.join('\n');
}
