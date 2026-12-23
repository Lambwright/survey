// Survey checks. The same code runs on the installer's phone and on Ben's review screen.
// level 'block': stops "Finish" unless the installer writes a reason (an override).
// level 'warn': shown, doesn't block.
// Each check has a stable id so an override survives edits elsewhere.
import { formatDim, sum } from './dims.js';
import { shotList, boxTitle, doorTypeLabel } from './model.js';

const IN = 16; // sixteenths per inch
const has = d => d && d.v != null;
const yn = v => v === true || v === false;

export function lineupMath(l) {
  const segs = l.segments || [];
  const total = sum(segs.map(s => s.width?.v));
  const missing = segs.filter(s => !has(s.width)).length;
  const doors = segs.filter(s => s.kind === 'door').length;
  const expected = has(l.roWidth) ? l.roWidth.v + 2 * (l.overlap?.v || 0) : null;
  return { total, missing, doors, expected, diff: expected != null ? total - expected : null };
}

// "4-3-3" -> 10
export const layoutDoorCount = s => (s || '').split(/[-\s,+]+/).filter(Boolean).reduce((a, n) => a + (Number(n) || 0), 0);

export function runChecks(job, photos = []) {
  const out = [];
  const add = (level, id, msg, where = {}) => out.push({ level, id, msg, ...where });

  // Job header (what the forms need)
  for (const [k, label] of [['sro', 'SRO number'], ['storeNo', 'Store #'], ['city', 'City'], ['installer', 'Installer name'], ['surveyDate', 'Survey date']])
    if (!String(job[k] || '').trim()) add('block', `job:${k}`, `${label} is missing.`, { tab: 'job' });
  if (!job.boxes.length) add('block', 'job:boxes', 'No boxes added.', { tab: 'job' });

  const names = new Map();
  for (const b of job.boxes) {
    const t = boxTitle(b), where = { boxId: b.id, tab: 'box' };
    const key = t.trim().toLowerCase();
    if (names.has(key)) add('warn', `box:${b.id}:dupname`, `Two boxes are called "${t}".`, where);
    names.set(key, b.id);

    if (!b.kpsType) add('block', `box:${b.id}:type`, `${t}: pick the KPS box type.`, where);
    if (b.role === 'connecting' && !b.connectsTo) add('block', `box:${b.id}:connects`, `${t}: connecting box, but which box does it connect to?`, where);
    for (const [k, label] of [['intFinish', 'interior finish'], ['extFinish', 'exterior finish'], ['floorIntFinish', 'floor interior finish']])
      if (!b[k]?.trim()) add('block', `box:${b.id}:${k}`, `${t}: ${label} is missing.`, where);
    for (const [k, label] of [['intWidth', 'interior width'], ['intLength', 'interior length'], ['intHeight', 'interior height'], ['extHeight', 'exterior height'], ['wallThick', 'wall thickness'], ['topThick', 'top panel thickness']])
      if (!has(b[k])) add('block', `box:${b.id}:${k}`, `${t}: ${label} not measured.`, where);
    if (has(b.wallThick) && (b.wallThick.v < 2 * IN || b.wallThick.v > 8 * IN))
      add('warn', `box:${b.id}:wallrange`, `${t}: wall thickness ${formatDim(b.wallThick.v)} is unusual (expect 2" to 8").`, where);
    if (has(b.intHeight) && has(b.extHeight) && b.extHeight.v < b.intHeight.v)
      add('block', `box:${b.id}:height`, `${t}: exterior height ${formatDim(b.extHeight.v)} is less than interior ${formatDim(b.intHeight.v)}.`, where);
    if (has(b.intHeight) && has(b.extHeight) && has(b.wallThick) && b.extHeight.v - b.intHeight.v > 3 * b.wallThick.v)
      add('warn', `box:${b.id}:heightgap`, `${t}: exterior is ${formatDim(b.extHeight.v - b.intHeight.v)} taller than interior. Check both.`, where);
    if (has(b.intHeight) && has(b.extHeight) && has(b.topThick) && Math.abs(b.extHeight.v - b.intHeight.v - b.topThick.v) > IN)
      add('warn', `box:${b.id}:heightsum`, `${t}: interior height + top panel = ${formatDim(b.intHeight.v + b.topThick.v)}, but exterior height is ${formatDim(b.extHeight.v)}. Check them, or note a raised floor.`, where);
    for (const [k, label] of [['coveBase', 'cove base'], ['windows', 'windows'], ['concealedTops', 'concealed tops'], ['battens', 'battens'], ['dropCeiling', 'drop ceiling outside']])
      if (!yn(b[k])) add('block', `box:${b.id}:${k}`, `${t}: answer Y/N for ${label}.`, where);
    if (b.coveBase && !has(b.coveBaseHeight)) add('block', `box:${b.id}:coveheight`, `${t}: cove base height?`, where);
    if (b.dropCeiling && !has(b.dropCeilingHeight)) add('block', `box:${b.id}:dropheight`, `${t}: height from floor to drop ceiling?`, where);
    if (b.windows && !(has(b.windowLength) && has(b.windowHeight) && has(b.windowFromFloor)))
      add('block', `box:${b.id}:windowdims`, `${t}: windows present, so length, height and height from floor are needed.`, where);
    for (const [k, label] of Object.entries({ intWidth: 'width', intLength: 'length', intHeight: 'height', extHeight: 'exterior height' }))
      if (b[k]?.note) add('warn', `box:${b.id}:${k}:note`, `${t}: interior ${label} ${b[k].note}.`, where);
    if (!b.openings.length && !b.lineups.length) add(b.role === 'connecting' ? 'warn' : 'block', `box:${b.id}:nodoors`, `${t}: no doors or lineups added.`, where);

    const longest = Math.max(b.intWidth?.v || 0, b.intLength?.v || 0);
    for (const o of b.openings) {
      const on = `${t}, ${o.name || 'door'}`, ow = { ...where, ownerId: o.id };
      if (!o.type) add('block', `o:${o.id}:type`, `${on}: door type?`, ow);
      if (!o.direction?.trim()) add('block', `o:${o.id}:dir`, `${on}: slide / swing direction?`, ow);
      if (!has(o.width) || !has(o.height)) add('block', `o:${o.id}:size`, `${on}: opening width and height needed.`, ow);
      if (!has(o.doorWidth) || !has(o.doorHeight)) add('block', `o:${o.id}:doorsize`, `${on}: width and height of the door itself needed (the opening is measured separately).`, ow);
      for (const [k, dk, label] of [['width', 'doorWidth', 'width'], ['height', 'doorHeight', 'height']]) if (o.type !== 'infit' && has(o[k]) && has(o[dk])) {
        if (o[k].v === o[dk].v) add('warn', `o:${o.id}:${dk}:same`, `${on}: door and opening ${label} are both ${formatDim(o[k].v)}. Were both measured?`, ow);
        if (o[k].v > o[dk].v) add('warn', `o:${o.id}:${dk}:small`, `${on}: door ${label} ${formatDim(o[dk].v)} is smaller than the opening ${formatDim(o[k].v)}. Were they swapped?`, ow);
      }
      if (!has(o.clearLeft) || !has(o.clearRight)) add('block', `o:${o.id}:clear`, `${on}: distance from each side of the opening to the nearest wall or corner?`, ow);
      if (longest && has(o.width) && o.width.v >= longest) add('block', `o:${o.id}:fits`, `${on}: opening ${formatDim(o.width.v)} is wider than the box's longest wall ${formatDim(longest)}.`, ow);
      if (has(b.intHeight) && has(o.height) && o.height.v >= b.intHeight.v) add('block', `o:${o.id}:fitsh`, `${on}: opening ${formatDim(o.height.v)} is as tall as the box ${formatDim(b.intHeight.v)}.`, ow);
      if (!o.jambGuard) add('block', `o:${o.id}:jamb`, `${on}: jamb guard condition? (KPS requires it.)`, ow);
      if (!o.manufacturer?.trim()) add('warn', `o:${o.id}:mfr`, `${on}: door manufacturer missing.`, ow);
      if (!o.modelSerial?.trim()) add('warn', `o:${o.id}:serial`, `${on}: model / serial missing (photograph the label if you can't read it).`, ow);
      if (o.offsetsNeeded === 'unsure') add('warn', `o:${o.id}:offsetsunsure`, `${on}: not sure if offsets are needed. Left blank on the KPS forms.`, ow);
      else if (!yn(o.offsetsNeeded)) add('block', `o:${o.id}:offsets`, `${on}: offsets needed Y/N?`, ow);
      if (o.offsetsNeeded === true && !has(o.offsetDepth)) add('block', `o:${o.id}:offsetdepth`, `${on}: offset depth to clear?`, ow);
      if (!yn(o.curbs)) add('block', `o:${o.id}:curbs`, `${on}: concrete curbs Y/N?`, ow);
      if (o.curbs && !o.curbInt && !o.curbExt) add('block', `o:${o.id}:curbside`, `${on}: curbs interior, exterior or both?`, ow);
      if (o.curbs && o.curbInt && !has(o.curbHeightInt)) add('block', `o:${o.id}:curbhi`, `${on}: interior curb height?`, ow);
      if (o.curbs && o.curbExt && !has(o.curbHeightExt)) add('block', `o:${o.id}:curbhe`, `${on}: exterior curb height?`, ow);
      if (!yn(o.bollards)) add('block', `o:${o.id}:bollards`, `${on}: bollards / goal posts Y/N?`, ow);
      if (o.bollards) {
        if (!o.bollardInt && !o.bollardExt) add('block', `o:${o.id}:bollside`, `${on}: bollards interior, exterior or both?`, ow);
        if (!o.bollardMount) add('block', `o:${o.id}:bollmount`, `${on}: bollards core drilled or bolted down?`, ow);
        if (!has(o.bollardDistance)) add('block', `o:${o.id}:bolldist`, `${on}: distance from wall to centre of bollard?`, ow);
      }
      if (has(o.wallThick) && has(b.wallThick) && o.wallThick.v !== b.wallThick.v)
        add('warn', `o:${o.id}:wall`, `${on}: wall thickness ${formatDim(o.wallThick.v)} differs from the box's ${formatDim(b.wallThick.v)}.`, ow);
      for (const k of ['width', 'height']) if (o[k]?.note) add('warn', `o:${o.id}:${k}:note`, `${on}: ${k} ${o[k].note}.`, ow);
    }

    for (const l of b.lineups) {
      const ln = `${t}, ${l.name || 'lineup'}`, lw = { ...where, ownerId: l.id };
      const m = lineupMath(l);
      if (!has(l.roWidth) || !has(l.roHeight)) add('block', `l:${l.id}:ro`, `${ln}: rough opening width and height needed.`, lw);
      if (!has(l.overlap)) add('block', `l:${l.id}:overlap`, `${ln}: how far does the frame flange overlap the opening each side? (0 if none)`, lw);
      if (!l.segments.length) add('block', `l:${l.id}:segs`, `${ln}: enter the pieces left to right (frames, doors, gaps, mullions).`, lw);
      if (m.missing) add('block', `l:${l.id}:segmissing`, `${ln}: ${m.missing} piece(s) have no width.`, lw);
      if (l.segments.length && !m.missing && m.expected != null && m.diff !== 0)
        add('block', `l:${l.id}:sum`, `${ln}: pieces add up to ${formatDim(m.total)}, but opening ${formatDim(l.roWidth.v)} + 2 x ${formatDim(l.overlap?.v || 0)} overlap = ${formatDim(m.expected)} (${m.diff > 0 ? 'over' : 'short'} by ${formatDim(Math.abs(m.diff))}).`, lw);
      if (l.layout && m.doors && layoutDoorCount(l.layout) !== m.doors)
        add('block', `l:${l.id}:count`, `${ln}: layout "${l.layout}" is ${layoutDoorCount(l.layout)} doors, but ${m.doors} doors were entered.`, lw);
      if (!l.layout?.trim()) add('warn', `l:${l.id}:layout`, `${ln}: section layout (e.g. 4-3-3) missing.`, lw);
      const doorWidths = new Set(l.segments.filter(s => s.kind === 'door' && has(s.width)).map(s => s.width.v));
      if (doorWidths.size > 1) add('warn', `l:${l.id}:doorwidths`, `${ln}: door widths differ (${[...doorWidths].map(v => formatDim(v)).join(', ')}). Check.`, lw);
    }

    // Photos
    const boxPhotos = photos.filter(p => p.boxId === b.id);
    for (const s of shotList(b)) {
      if (!s.required) continue;
      if (!boxPhotos.some(p => p.shot === s.key)) add('block', `ph:${b.id}:${s.key}`, `${t}: photo missing: ${s.label}.`, { boxId: b.id, tab: 'photos' });
    }
  }

  // Connecting boxes: max 2 per primary (form has 2 slots), and the target must exist.
  for (const b of job.boxes.filter(x => x.role === 'primary')) {
    const conn = job.boxes.filter(x => x.role === 'connecting' && x.connectsTo === b.id);
    if (conn.length > 2) add('block', `box:${b.id}:toomanyconn`, `${boxTitle(b)}: ${conn.length} connecting boxes, but the KPS form has room for 2.`, { boxId: b.id, tab: 'box' });
  }
  for (const b of job.boxes.filter(x => x.role === 'connecting' && x.connectsTo))
    if (!job.boxes.some(x => x.id === b.connectsTo && x.role === 'primary'))
      add('block', `box:${b.id}:connmissing`, `${boxTitle(b)}: the box it connects to isn't a primary box in this job.`, { boxId: b.id, tab: 'box' });

  if (job.boxes.length && !photos.some(p => p.boxId === 'job' && p.shot === 'signed-sro'))
    add('warn', 'job:signedsro', 'No photo of the signed SRO yet.', { tab: 'photos' });

  // Any measurement that couldn't be read
  for (const b of job.boxes) {
    const scan = (obj, label, ownerId) => {
      for (const [k, v] of Object.entries(obj)) if (v && typeof v === 'object' && 'raw' in v && v.error)
        add('block', `err:${ownerId}:${k}`, `${label}: "${v.raw}" isn't a measurement I can read (${k}).`, { boxId: b.id, ownerId, tab: 'box' });
    };
    scan(b, boxTitle(b), b.id);
    b.openings.forEach(o => scan(o, `${boxTitle(b)}, ${o.name}`, o.id));
    b.lineups.forEach(l => { scan(l, `${boxTitle(b)}, ${l.name}`, l.id); l.segments.forEach((s, i) => scan(s, `${boxTitle(b)}, ${l.name} piece ${i + 1}`, s.id)); });
  }

  return out;
}

export function summarize(checks, overrides = {}) {
  const blocking = checks.filter(c => c.level === 'block' && !overrides[c.id]?.trim());
  return { blocking, overridden: checks.filter(c => c.level === 'block' && overrides[c.id]?.trim()), warnings: checks.filter(c => c.level === 'warn'), ok: !blocking.length };
}

export const describeOpening = o => [doorTypeLabel(o.type), o.direction].filter(Boolean).join(', ');
