import { describe, it, expect } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { xlsxText } from './xlsx.js';
import { openZips, prepareFile, requestBody, jobFromIntake, sameSro } from './intake.js';

// A minimal zip, one file stored and the rest compressed, like a real workbook.
function zip(files) {
  const parts = [], dir = [];
  let at = 0;
  Object.entries(files).forEach(([name, text], i) => {
    const n = Buffer.from(name), raw = Buffer.from(text), data = i ? deflateRawSync(raw) : raw;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(i ? 8 : 0, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(i ? 8 : 0, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, data); dir.push(c, n); at += 30 + n.length + data.length;
  });
  const d = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length / 2, 8); e.writeUInt16LE(dir.length / 2, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, e]);
}
const book = () => zip({
  'xl/workbook.xml': '<workbook><sheets><sheet name="DETAILS &amp; SCOPE" sheetId="1" r:id="rId2"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId2" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><t>STORE #</t></si><si><r><t>Dairy </t></r><r><t xml:space="preserve">Cooler</t></r></si></sst>',
  'xl/worksheets/sheet1.xml': '<row><c r="A1" t="s"><v>0</v></c><c r="B1" s="4"/><c r="C1"><v>42</v></c><c r="A2" s="1" t="s"><v>1</v></c><c r="B2" t="inlineStr"><is><t>a &lt; b</t></is></c></row>',
});

describe('intake', () => {
  it('reads an Excel workbook, skipping empty cells', async () => {
    const b = book();
    expect(await xlsxText(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))).toBe('Sheet: DETAILS & SCOPE\nA1: STORE #\nC1: 42\nA2: Dairy Cooler\nB2: a < b');
  });

  it('prepares each kind of file and explains the ones it can\'t take', async () => {
    const docs = await Promise.all([new File(['%PDF-1'], 'SRO.PDF'), new File([book()], 'w.xlsx')].map(prepareFile));
    const { files } = await requestBody(docs);
    expect(files[0]).toEqual({ name: 'SRO.PDF', type: 'application/pdf', data: btoa('%PDF-1') });
    expect(files[1].text).toContain('Dairy Cooler');
    await expect(prepareFile(new File(['x'], 'mail.msg'))).rejects.toThrow(/email box/);
    await expect(prepareFile(new File(['x'], 'broken.xlsx'))).rejects.toThrow(/Excel/);
    await expect(prepareFile(new File(['x'], 'a.docx'))).rejects.toThrow(/not a PDF/);
  });

  it('opens a zip of attachments, folders and all, and skips system files', async () => {
    const z = new File([zip({ 'KPS/SRO.pdf': '%PDF-1', 'KPS/': '', '__MACOSX/KPS/._SRO.pdf': 'x', 'KPS/plans/plan #1.pdf': '%PDF-2' })], 'Attachments.zip');
    const { files, errors } = await openZips([z, new File(['a'], 'loose.png')]);
    expect(errors).toEqual([]);
    expect(files.map(f => f.name)).toEqual(['SRO.pdf', 'plan #1.pdf', 'loose.png']);
    expect(await files[1].text()).toBe('%PDF-2');
  });

  it('explains zips it can\'t use, without losing the other files', async () => {
    const locked = zip({ 'a.pdf': '%PDF-1' });
    locked.writeUInt16LE(1, locked.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 8);
    const r = await openZips([new File(['nope'], 'bad.zip'), new File([locked], 'locked.zip'), new File([zip({})], 'empty.zip'), new File(['a'], 'b.png')]);
    expect(r.files.map(f => f.name)).toEqual(['b.png']);
    expect(r.errors).toEqual(['bad.zip: couldn\'t open this zip.', 'a.pdf: password-protected in locked.zip. Unzip it first.', 'empty.zip: there\'s nothing in this zip.']);
  });

  it('makes a survey with no defaults standing in for missing details, and nothing measured', () => {
    const job = jobFromIntake({ sro: ' S10001 ', storeNo: '0001' }, [{ name: 'Dairy Cooler', kpsType: 'Dairy Cooler', notes: 'No. 1 on the plan' }]);
    expect(job).toMatchObject({ sro: 'S10001', customer: '', province: '', surveyDate: '', status: 'draft' });
    expect(job.boxes).toHaveLength(1);
    expect(job.boxes[0]).toMatchObject({ name: 'Dairy Cooler', notes: 'No. 1 on the plan', intWidth: { v: null } });
    expect(jobFromIntake({}, []).boxes).toHaveLength(1);
  });

  it('spots an SRO that already has a survey, however it is written', () => {
    expect(sameSro([{ sro: 'S000010001' }], 's10001')).toBeTruthy();
    expect(sameSro([{ sro: '' }], '')).toBeUndefined();
  });
});
