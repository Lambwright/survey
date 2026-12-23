// Builds the KPS package PDF in the browser (pdf-lib). Layout follows the first hand-built prototype
// (kept privately with the samples): cover + contents, then per primary box: Remodel Scope Form
// (with its connecting boxes), Door Info Sheets, lineup tables, sketches, photos 6 per page; then
// the signed SRO photo. Forms are filled then flattened so every viewer shows the same thing.
import { PDFDocument, PDFName, PDFRadioGroup, PDFCheckBox, StandardFonts, rgb } from 'pdf-lib';
import { header as SH, boxes as SB, YES, NO } from './scopeFormMap.js';
import { formatDim } from './dims.js';
import { shotList, boxTitle, doorTypeLabel, SEGMENT_KINDS, captionFor } from './model.js';
import { lineupMath } from './checks.js';

const W = 612, H = 792, M = 40;
const NAVY = rgb(0.12, 0.23, 0.37), GREY = rgb(0.42, 0.45, 0.5), LINE = rgb(0.85, 0.87, 0.9), INK = rgb(0.1, 0.1, 0.12);
const BASE = import.meta.env?.BASE_URL ?? '/';

const fd = d => (d && d.v != null ? formatDim(d.v, { unit: false }) : '');
const fdu = d => (d && d.v != null ? formatDim(d.v) : '');
const dmy = iso => (iso ? iso.split('-').reverse().join('-') : '');

// Site measurements the KPS forms have no blank for.
function extraRows(b) {
  const yn = v => (v === true ? 'Yes' : v === false ? 'No' : '');
  const rows = [['Top panel thickness', fdu(b.topThick)], ['Existing battens', yn(b.battens)], ['Cove base height', b.coveBase ? fdu(b.coveBaseHeight) : ''],
    ['Floor to drop ceiling, outside', b.dropCeiling ? fdu(b.dropCeilingHeight) : b.dropCeiling === false ? 'No drop ceiling' : '']];
  for (const o of b.openings) rows.push([`${o.name}: left of opening to wall or corner`, fdu(o.clearLeft)], [`${o.name}: right of opening to wall or corner`, fdu(o.clearRight)], [`${o.name}: what's beside it`, o.beside]);
  return rows.filter(r => r[1]);
}

function wrap(text, f, size, width) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (f.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

// pdf-lib's standard fonts are WinAnsi: replace characters it can't encode.
const safe = s => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7E\n -ÿ·•]/g, '?');

// The Scope Form's own Y/N marks are tiny ticks, and some PDF viewers don't show them at all.
// Replace them with drawn shapes: a ring around Y or N, a tick on the words (Hinge, Left...).
function drawScopeMarks(f, form) {
  for (const fld of form.getFields()) {
    const ring = fld instanceof PDFRadioGroup;
    if (!ring && !(fld instanceof PDFCheckBox)) continue;
    for (const w of fld.acroField.getWidgets()) {
      const { width: a, height: c } = w.getRectangle(), states = w.dict.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
      const x = a / 2, y = c / 2, rx = x - 0.6, ry = y - 0.6, kx = 0.5523 * rx, ky = 0.5523 * ry;
      const path = ring
        ? `${x + rx} ${y} m ${x + rx} ${y + ky} ${x + kx} ${y + ry} ${x} ${y + ry} c ${x - kx} ${y + ry} ${x - rx} ${y + ky} ${x - rx} ${y} c ${x - rx} ${y - ky} ${x - kx} ${y - ry} ${x} ${y - ry} c ${x + kx} ${y - ry} ${x + rx} ${y - ky} ${x + rx} ${y} c S`
        : `1 ${y} m ${a * 0.38} 1.2 l ${a - 1} ${c - 1} l S`;
      for (const [key] of states.entries()) if (key !== PDFName.of('Off'))
        states.set(key, f.context.register(f.context.stream(`q 0.1 0.25 0.7 RG 1.3 w ${path} Q`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, a, c] })));
    }
  }
}

export async function buildPackage(job, photos, { fetchTemplate } = {}) {
  const getT = fetchTemplate || (name => fetch(`${BASE}forms/${name}`).then(r => { if (!r.ok) throw new Error(`Form template ${name} not found (web/public/forms).`); return r.arrayBuffer(); }));
  const [scopeBytes, doorBytes] = await Promise.all([getT('scope-form.pdf'), getT('door-info-sheet.pdf')]);

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const text = (p, s, o) => p.drawText(safe(s), o);
  const store = `${job.customer} #${job.storeNo}`;
  const city = [job.city, job.province].filter(Boolean).join(', ');
  const contents = [];
  const formPages = new Set();
  const imgCache = new Map();

  async function embed(ph) {
    if (!imgCache.has(ph.id)) imgCache.set(ph.id, await doc.embedJpg(await ph.blob.arrayBuffer()));
    return imgCache.get(ph.id);
  }

  function chrome(page, title) {
    page.drawRectangle({ x: 0, y: H - 34, width: W, height: 34, color: NAVY });
    text(page, `SRO ${job.sro}  ·  ${store}  ·  ${city}`, { x: M, y: H - 22, size: 10, font: bold, color: rgb(1, 1, 1) });
    const r = `Site survey  ·  ${job.company}`;
    text(page, r, { x: W - M - font.widthOfTextAtSize(r, 9), y: H - 22, size: 9, font, color: rgb(0.85, 0.9, 1) });
    if (title) text(page, title, { x: M, y: H - 64, size: 16, font: bold, color: INK });
  }
  function newPage(title, section) {
    const p = doc.addPage([W, H]);
    chrome(p, title);
    if (section) contents.push({ section, page: doc.getPageCount() });
    return p;
  }
  async function fitImage(page, ph, x, y, w, h) {
    const im = await embed(ph);
    const s = Math.min(w / im.width, h / im.height);
    const iw = im.width * s, ih = im.height * s, ix = x + (w - iw) / 2, iy = y + (h - ih) / 2;
    page.drawImage(im, { x: ix, y: iy, width: iw, height: ih });
    page.drawRectangle({ x: ix, y: iy, width: iw, height: ih, borderColor: LINE, borderWidth: 0.5 });
  }
  async function fullImagePage(title, section, ph, note) {
    const p = newPage(title, section);
    let top = H - 76;
    if (note) { for (const l of wrap(safe(note), font, 9.5, W - 2 * M)) { text(p, l, { x: M, y: top - 4, size: 9.5, font, color: GREY }); top -= 13; } top -= 6; }
    await fitImage(p, ph, M, 46, W - 2 * M, top - 52);
  }
  let photoNo = 0;
  async function photoPages(title, section, list) {
    const cols = 2, rows = 3, gap = 14, cw = (W - 2 * M - gap) / cols, ch = (H - 90 - 46) / rows;
    for (let i = 0; i < list.length; i += cols * rows) {
      const p = newPage(`${title}: photos`, i === 0 ? section : null);
      for (const [k, ph] of list.slice(i, i + cols * rows).entries()) {
        photoNo++;
        const c = k % cols, r = Math.floor(k / cols), x = M + c * (cw + gap), yTop = H - 82 - r * ch;
        await fitImage(p, ph, x, yTop - ch + 34, cw, ch - 40);
        wrap(safe(`${photoNo}. ${ph.caption}`), font, 8.5, cw).slice(0, 2)
          .forEach((l, j) => text(p, l, { x, y: yTop - ch + 22 - j * 10, size: 8.5, font: j === 0 ? bold : font, color: INK }));
      }
    }
  }
  function tablePage(title, section, intro, head, rows, foot) {
    let p = newPage(title, section), y = H - 92;
    const colW = (W - 2 * M) / head.length;
    for (const l of wrap(safe(intro), font, 10, W - 2 * M)) { text(p, l, { x: M, y, size: 10, font, color: INK }); y -= 13.5; }
    y -= 8;
    const row = (cells, f) => {
      if (y < 70) { p = newPage(`${title} (cont.)`); y = H - 92; }
      cells.forEach((c, i) => text(p, c, { x: M + i * colW, y, size: 9.5, font: f, color: INK }));
      y -= 4; p.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE }); y -= 12;
    };
    row(head, bold);
    rows.forEach(r => row(r, font));
    y -= 6;
    for (const l of foot) { for (const w of wrap(safe(l), bold, 10, W - 2 * M)) { text(p, w, { x: M, y, size: 10, font: bold, color: NAVY }); y -= 13.5; } }
  }
  async function formPage(bytes, fill, section, marks) {
    const f = await PDFDocument.load(bytes);
    const form = f.getForm();
    const helv = await f.embedFont(StandardFonts.Helvetica);
    fill(form, helv);
    form.updateFieldAppearances(helv);
    marks?.(f, form);
    form.flatten();
    const [pg] = await doc.copyPages(f, [0]);
    doc.addPage(pg);
    formPages.add(doc.getPageCount() - 1);
    if (section) contents.push({ section, page: doc.getPageCount() });
  }
  const setText = (form, name, v) => { if (v) form.getTextField(name).setText(safe(v)); };
  const setYN = (form, name, v) => { if (v === true) form.getRadioGroup(name).select(YES); else if (v === false) form.getRadioGroup(name).select(NO); };

  // ---------- Remodel Scope Form ----------
  // The door size blanks are short: shrink "59 15/16" so it doesn't run into the W and H.
  function setFitted(form, name, v, f) {
    setText(form, name, v);
    if (!v) return;
    form.getTextField(name).acroField.setDefaultAppearance(`/Helv ${Math.max(4.8, Math.min(7, 16 / f.widthOfTextAtSize(v, 1))).toFixed(2)} Tf 0 g`);
  }
  function fillScopeSlot(form, i, b, f) {
    const m = SB[i], main = b.openings[0];
    const t = {
      descType: b.kpsType && b.kpsType !== b.name ? `${b.name} (${b.kpsType})` : b.name,
      intFinish: b.intFinish, extFinish: b.extFinish, kysorSerial: b.kysorSerial,
      floorIntFinish: b.floorIntFinish, floorExtFinish: b.floorExtFinish, coveBaseFinish: b.coveBaseFinish,
      wallThick: fdu(b.wallThick), intWidth: fdu(b.intWidth), intLength: fdu(b.intLength), intHeight: fdu(b.intHeight), extHeight: fdu(b.extHeight),
      windowLength: b.windows ? fdu(b.windowLength) : '', windowHeight: b.windows ? fdu(b.windowHeight) : '', windowHeightFromFloor: b.windows ? fdu(b.windowFromFloor) : '',
    };
    if (main) Object.assign(t, {
      offsetDepth: main.offsetsNeeded === true ? fdu(main.offsetDepth) : '',
      curbHeightInt: main.curbs && main.curbInt ? fdu(main.curbHeightInt) : '', curbHeightExt: main.curbs && main.curbExt ? fdu(main.curbHeightExt) : '',
      bollardDistance: main.bollards ? fdu(main.bollardDistance) : '',
    });
    for (const [k, v] of Object.entries(t)) setText(form, m.text[k], v);
    for (const k of ['doorWidth', 'doorHeight']) setFitted(form, m.text[k], fd(main?.[k]), f);
    setYN(form, m.yn.coveBase, b.coveBase);
    setYN(form, m.yn.windows, b.windows);
    setYN(form, m.yn.concealedTops, b.concealedTops);
    if (b.openings.length) setYN(form, m.yn.jambGuardsNeedReplacing, b.openings.some(o => o.jambGuard === 'Needs Replaced'));
    if (main) {
      setYN(form, m.yn.offsetsNeeded, main.offsetsNeeded);
      setYN(form, m.yn.curbsPresent, main.curbs);
      setYN(form, m.yn.bollardsAtDoor, main.bollards);
      // Assumption pending Ben's answer: "Core Drilled or Bolted: Y / N" -> Y = core drilled, N = bolted.
      if (main.bollards && main.bollardMount) setYN(form, m.yn.bollardsCoreDrilled, main.bollardMount === 'Core Drilled');
      const ck = n => form.getCheckBox(m.checks[n]).check();
      if (main.type === 'slide') ck('doorSlide');
      if (['swing', 'da', 'double-swing', 'infit'].includes(main.type)) ck('doorHinge');
      if (main.type === 'rollup') ck('doorRollSeal');
      if (/left/i.test(main.direction)) ck('doorLeft');
      if (/right/i.test(main.direction)) ck('doorRight');
      if (main.bollards && main.bollardInt) ck('bollardsInt');
      if (main.bollards && main.bollardExt) ck('bollardsExt');
    }
  }

  // ---------- Door Info Sheet ----------
  function doorFill(b, o, n, lineup) {
    return form => {
      const t = {
        walkinName: boxTitle(b), doorNo: String(n), storeNo: job.storeNo, date: dmy(job.surveyDate),
        interiorFinish: o?.intFinish || b.intFinish, exteriorFinish: o?.extFinish || b.extFinish,
        wallThickness: fdu(o?.wallThick?.v != null ? o.wallThick : b.wallThick),
      };
      if (lineup) {
        const m = lineupMath(lineup);
        Object.assign(t, { openingWidth: fd(lineup.roWidth), openingHeight: fd(lineup.roHeight), doorType: `Glass (${m.doors})`,
          glassSectionLayout: lineup.layout, manufacturer: lineup.manufacturer, modelSerial: lineup.modelSerial, notes: lineup.notes });
      } else {
        Object.assign(t, { rackNo: o.rackNo, openingWidth: fd(o.width), openingHeight: fd(o.height), doorType: doorTypeLabel(o.type), slideSwingDirection: o.direction,
          manufacturer: o.manufacturer, modelSerial: o.modelSerial, doorOffsets: o.offsetsNeeded === true ? fd(o.offsetDepth) : o.offsetsNeeded === false ? 'None' : '',
          floorDrains: o.floorDrains, notes: o.notes });
        if (o.jambGuard) form.getRadioGroup('jambGuard').select(o.jambGuard);
        if (o.curbs != null) form.getRadioGroup('curbs').select(o.curbs ? 'Yes' : 'No');
        if (o.curbs && o.curbInt) form.getCheckBox('curbInterior').check();
        if (o.curbs && o.curbExt) form.getCheckBox('curbExterior').check();
        if (o.bollards != null) form.getRadioGroup('bollards').select(o.bollards ? 'Yes' : 'No');
        if (o.bollards && o.bollardMount) form.getRadioGroup('bollardMount').select(o.bollardMount);
      }
      for (const [k, v] of Object.entries(t)) setText(form, k, v);
      // Required-photo ticks: ticked when the matching shot exists for this door / lineup or the box.
      const owner = lineup?.id || o?.id;
      const shots = shotList(b).filter(s => s.dis && (!s.owner || s.owner === owner));
      for (let k = 1; k <= 7; k++) {
        const keys = shots.filter(s => s.dis === k).map(s => s.key);
        if (keys.length && keys.every(key => photos.some(p => p.boxId === b.id && p.shot === key))) form.getCheckBox(`photo${k}`).check();
      }
    };
  }

  // ---------- Cover ----------
  const primaries = job.boxes.filter(b => b.role !== 'connecting' || !job.boxes.some(x => x.id === b.connectsTo));
  {
    const p = doc.addPage([W, H]);
    p.drawRectangle({ x: 0, y: H - 250, width: W, height: 250, color: NAVY });
    text(p, 'SITE SURVEY REPORT', { x: M, y: H - 90, size: 13, font: bold, color: rgb(0.75, 0.83, 0.95) });
    text(p, store, { x: M, y: H - 135, size: 34, font: bold, color: rgb(1, 1, 1) });
    text(p, city, { x: M, y: H - 170, size: 20, font, color: rgb(1, 1, 1) });
    text(p, `SRO ${job.sro}${job.kpsRef ? `  ·  KPS job ref. ${job.kpsRef}` : ''}`, { x: M, y: H - 205, size: 12, font, color: rgb(0.85, 0.9, 1) });
    const rows = [
      ['Client', 'KPS Global'], job.kpsContact && ['KPS contact', job.kpsContact], job.address && ['Store address', job.address],
      ['Survey date', dmy(job.surveyDate)], ['Surveyed by', `${job.installer}, ${job.company}`], ['Report issued', dmy(new Date().toLocaleDateString('en-CA'))],
      ['Boxes surveyed', job.boxes.map(boxTitle).join(', ')],
    ].filter(Boolean);
    let y = H - 300;
    for (const [k, v] of rows) {
      text(p, k, { x: M, y, size: 10, font, color: GREY });
      const lines = wrap(safe(v), bold, 11, W - 2 * M - 120);
      lines.forEach((l, i) => text(p, l, { x: M + 120, y: y - i * 14, size: 11, font: bold, color: INK }));
      y -= 22 + (lines.length - 1) * 14;
      p.drawLine({ start: { x: M, y: y + 14 }, end: { x: W - M, y: y + 14 }, thickness: 0.5, color: LINE });
    }
    text(p, 'Contents', { x: M, y: y - 20, size: 13, font: bold, color: NAVY });
    contents.coverY = y - 44; contents.coverPage = p;
  }

  // ---------- Boxes ----------
  const sortPhotos = b => {
    const order = shotList(b).map(s => s.key);
    return photos.filter(p => p.boxId === b.id).map(p => ({ ...p, caption: captionFor(job, b, p.shot, p.note) })).sort((a, c) => (order.indexOf(a.shot) - order.indexOf(c.shot)) || (a.seq || 0) - (c.seq || 0) || a.takenAt.localeCompare(c.takenAt));
  };
  for (const prim of primaries) {
    const group = [prim, ...job.boxes.filter(x => x !== prim && x.role === 'connecting' && x.connectsTo === prim.id).slice(0, 2)];
    await formPage(scopeBytes, (form, f) => {
      for (const [k, v] of Object.entries({ storeNo: job.storeNo, cityState: city, date: dmy(job.surveyDate), serviceTechName: job.installer,
        serviceTechNo: job.installerPhone, wmTech: job.storeContact, wmTechPhone: job.storeContactPhone })) setText(form, SH[k], v);
      group.forEach((b, i) => fillScopeSlot(form, i, b, f));
    }, boxTitle(prim) + (group.length > 1 ? ` (with ${group.slice(1).map(boxTitle).join(', ')})` : ''), drawScopeMarks);

    for (const b of group) {
      let n = 0;
      for (const o of b.openings) await formPage(doorBytes, doorFill(b, o, ++n), null);
      for (const l of b.lineups) {
        await formPage(doorBytes, doorFill(b, null, ++n, l), null);
        const m = lineupMath(l);
        let run = 0;
        const rows = l.segments.map((s, i) => { run += s.width?.v || 0; return [String(i + 1), (SEGMENT_KINDS.find(k => k[0] === s.kind)?.[1] ?? s.kind) + (s.hinge ? ` (hinge ${s.hinge})` : ''), fdu(s.width), formatDim(run)]; });
        tablePage(`${boxTitle(b)}: ${l.name}, pieces left to right`, null,
          `Rough opening ${fdu(l.roWidth)} W x ${fdu(l.roHeight)} H. Frame flange overlap ${fdu(l.overlap) || '0"'} each side. ${m.doors} glass doors${l.layout ? `, layout ${l.layout}` : ''}.`,
          ['#', 'Piece', 'Width', 'Running total'], rows,
          [m.expected != null ? (m.diff === 0 ? `Pieces total ${formatDim(m.total)} = opening + 2 x overlap. Checks out.` : `Pieces total ${formatDim(m.total)}; opening + 2 x overlap = ${formatDim(m.expected)}. Difference ${formatDim(m.diff)} (installer's reason recorded with the survey).`) : '']);
      }
      const ph = sortPhotos(b);
      const sketches = ph.filter(p => p.shot === 'sketch');
      for (const [i, s] of sketches.entries()) await fullImagePage(`${boxTitle(b)}: drawing${sketches.length > 1 ? ` ${i + 1}` : ''}`, null, s, s.note);
      const rest = ph.filter(p => p.shot !== 'sketch');
      const extra = extraRows(b);
      if (extra.length) tablePage(`${boxTitle(b)}: other measurements`, null, 'Measured on site. The KPS forms have no blank for these.', ['Item', 'Measurement'], extra, []);
      if (b.notes?.trim()) tablePage(`${boxTitle(b)}: notes`, null, b.notes, [], [], []);
      if (rest.length) await photoPages(boxTitle(b), null, rest);
    }
  }

  const sro = photos.filter(p => p.boxId === 'job' && p.shot === 'signed-sro');
  for (const [i, s] of sro.entries()) await fullImagePage('Signed SRO', i === 0 ? 'Signed SRO' : null, s);

  // ---------- Contents + footers ----------
  let y = contents.coverY;
  for (const c of contents) {
    if (y < 50) break;
    text(contents.coverPage, c.section, { x: M, y, size: 10.5, font, color: INK });
    const n = String(c.page);
    text(contents.coverPage, n, { x: W - M - font.widthOfTextAtSize(n, 10.5), y, size: 10.5, font, color: INK });
    y -= 17;
  }
  const n = doc.getPageCount();
  doc.getPages().forEach((p, i) => {
    if (i === 0) return;
    const s = `Page ${i + 1} of ${n}`;
    text(p, s, { x: W - M - font.widthOfTextAtSize(s, 8), y: 20, size: 8, font, color: GREY });
    if (!formPages.has(i)) text(p, `Prepared by ${job.company} for KPS Global`, { x: M, y: 20, size: 8, font, color: GREY });
  });
  doc.setTitle(safe(`SRO ${job.sro} ${store} ${city} - Site Survey Report`));
  doc.setAuthor(safe(job.company));
  const bytes = await doc.save();
  return { bytes, pages: n, filename: safe(`SRO ${job.sro} - ${store} ${city} - Survey Report.pdf`).replace(/[#/\\:*?"<>|]/g, '').replace(/,/g, '') };
}
