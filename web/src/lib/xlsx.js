// Text of an Excel workbook, for reading KPS's survey worksheet: "Sheet: NAME" then "A1: value" lines.
// .xlsx is a zip of XML files; the browser can unzip it without a library.

const dec = new TextDecoder();

async function unzip(buf) {
  const v = new DataView(buf), n = buf.byteLength;
  let end = n - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not an Excel file');
  const files = new Map();
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), skip = v.getUint16(p + 30, true) + v.getUint16(p + 32, true), at = v.getUint32(p + 42, true);
    files.set(dec.decode(new Uint8Array(buf, p + 46, nameLen)), { method, size, at });
    p += 46 + nameLen + skip;
  }
  return async name => {
    const f = files.get(name);
    if (!f) return '';
    const start = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const data = new Blob([new Uint8Array(buf, start, f.size)]);
    if (f.method === 0) return data.text();
    if (f.method !== 8) throw new Error('Unsupported Excel file');
    return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}

const ENT = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const plain = s => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m));
const attr = (tag, name) => plain(tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '');
const texts = xml => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => plain(m[1])).join('');

export async function xlsxText(buf) {
  const read = await unzip(buf);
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
