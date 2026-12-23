// Survey data model. One job holds boxes; a box holds openings (one Door Info Sheet each) and
// reach-in lineups. Every measurement is a dim: { v: sixteenths|null, raw: 'as typed', note? }.
// Y/N answers are true / false / null (null = not answered yet). offsetsNeeded can also be 'unsure'.
// Surveys saved before a field was added don't have it: treat missing as not answered.

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
export const dim = () => ({ v: null, raw: '' });

export const PROVINCES = {
  BC: 'America/Vancouver', AB: 'America/Edmonton', SK: 'America/Regina', MB: 'America/Winnipeg',
  ON: 'America/Toronto', QC: 'America/Toronto', NB: 'America/Halifax', NS: 'America/Halifax',
  PE: 'America/Halifax', NL: 'America/St_Johns', YT: 'America/Whitehorse', NT: 'America/Yellowknife', NU: 'America/Iqaluit',
};

export const KPS_TYPES = ['Dairy Cooler', 'Produce Cooler', 'Meat Cooler', 'Deli Cooler', 'Poultry Cooler', 'Bakery Cooler',
  'Bakery Freezer', 'Frozen Freezer', 'Meat Prep', 'Floral Cooler', 'Other'];

export const DOOR_TYPES = [
  ['slide', 'Slide'], ['swing', 'Swing (hinged)'], ['da', 'D/A (double acting)'], ['double-swing', 'Double swing pair'],
  ['infit', 'Infit swing'], ['rollup', 'Roll-up'], ['other', 'Other'],
];
export const doorTypeLabel = t => DOOR_TYPES.find(d => d[0] === t)?.[1] ?? '';

export const SEGMENT_KINDS = [
  ['frame', 'End frame'], ['door', 'Glass door'], ['gap', 'Gap'], ['mullion', 'Mullion'],
  ['fixed', 'Fixed panel'], ['filler', 'Filler'],
];

export function newJob() {
  return {
    id: uid(), createdAt: new Date().toISOString(), status: 'draft',
    sro: '', customer: 'Walmart', storeNo: '', city: '', province: 'AB', address: '',
    kpsRef: '', kpsContact: '', storeContact: '', storeContactPhone: '',
    installer: '', installerPhone: '', company: 'Einbau Ltd',
    surveyDate: new Date().toLocaleDateString('en-CA'), // local YYYY-MM-DD
    deadlineDate: '', bufferMin: 30,
    boxes: [], overrides: {}, reviewNotes: '', fixList: '',
  };
}

export function newBox(n = 1) {
  return {
    id: uid(), name: `Box ${n}`, kpsType: '', role: 'primary', connectsTo: '',
    intFinish: '', extFinish: '', floorIntFinish: '', floorExtFinish: '',
    coveBase: null, coveBaseFinish: '', coveBaseHeight: dim(), kysorSerial: '',
    wallThick: dim(), intWidth: dim(), intLength: dim(), intHeight: dim(), extHeight: dim(),
    windows: null, windowLength: dim(), windowHeight: dim(), windowFromFloor: dim(),
    concealedTops: null, topThick: dim(), battens: null, dropCeiling: null, dropCeilingHeight: dim(), notes: '',
    openings: [], lineups: [],
  };
}

export function newOpening(n = 1) {
  return {
    id: uid(), name: `Door ${n}`, wall: '', type: '', direction: '',
    width: dim(), height: dim(), doorWidth: dim(), doorHeight: dim(), // opening, then the door itself
    clearLeft: dim(), clearRight: dim(), beside: '', // from the edge of the opening, not the door or frame
    intFinish: '', extFinish: '', wallThick: dim(),
    manufacturer: '', modelSerial: '', rackNo: '',
    jambGuard: '', offsetsNeeded: null, offsetDepth: dim(),
    curbs: null, curbInt: false, curbExt: false, curbHeightInt: dim(), curbHeightExt: dim(),
    bollards: null, bollardInt: false, bollardExt: false, bollardDistance: dim(), bollardMount: '',
    floorDrains: '', notes: '',
  };
}

export function newLineup(n = 1) {
  return { id: uid(), name: `Lineup ${n}`, roWidth: dim(), roHeight: dim(), overlap: dim(), frameHeight: dim(), layout: '', manufacturer: '', modelSerial: '', segments: [], notes: '' };
}

export const newSegment = kind => ({ id: uid(), kind, width: dim(), hinge: '' });

// Shot list. Order follows KPS's photo rules: front door first, then clockwise from the inside
// left wall; drawing and forms last. Door Info Sheet items 1-7 are tied to each opening / lineup.
export function shotList(box) {
  const shots = [
    { key: 'ext-entrance', label: 'Exterior: entrance / front door', required: true },
    { key: 'ext-view', label: 'Exterior view: walls, doors, soffit walls', required: true, dis: 5 },
    { key: 'int-door', label: 'Interior: front door from inside', required: true },
    { key: 'int-left', label: 'Interior: left wall (start clockwise)', required: true },
    { key: 'int-back', label: 'Interior: back wall', required: true },
    { key: 'int-right', label: 'Interior: right wall', required: true },
    { key: 'int-front', label: 'Interior: front wall', required: true },
    { key: 'ceiling', label: 'Ceiling / concealed tops', required: true },
    { key: 'floor', label: 'Panel-to-floor connection', required: true },
  ];
  for (const o of box.openings) {
    const n = o.name || 'Door';
    shots.push({ key: `o:${o.id}:jambs`, label: `${n}: all jambs and thresholds`, required: true, dis: 1, owner: o.id });
    shots.push({ key: `o:${o.id}:electrical`, label: `${n}: electrical (switches, lights, disconnects)`, required: true, dis: 2, owner: o.id });
    if (o.floorDrains?.trim()) shots.push({ key: `o:${o.id}:drains`, label: `${n}: drain lines`, required: true, dis: 3, owner: o.id });
    if (o.curbs) shots.push({ key: `o:${o.id}:curbs`, label: `${n}: curbs`, required: true, dis: 4, owner: o.id });
    if (o.bollards) shots.push({ key: `o:${o.id}:bollards`, label: `${n}: bollards / goal posts`, required: true, owner: o.id });
    if (o.type === 'da') shots.push({ key: `o:${o.id}:da-ext`, label: `${n}: exterior sales-floor view of D/A door`, required: true, dis: 6, owner: o.id });
  }
  for (const l of box.lineups) {
    const n = l.name || 'Lineup';
    shots.push({ key: `l:${l.id}:overall`, label: `${n}: whole lineup`, required: true, dis: 7, owner: l.id });
    shots.push({ key: `l:${l.id}:frames`, label: `${n}: door frames`, required: true, dis: 7, owner: l.id });
    shots.push({ key: `l:${l.id}:label`, label: `${n}: manufacturer label (serial + model)`, required: true, dis: 7, owner: l.id });
  }
  shots.push({ key: 'sketch', label: 'Drawing / sketch of the box', required: true });
  shots.push({ key: 'other', label: 'Other (anything worth showing)', required: false, multi: true });
  return shots;
}

export const boxTitle = b => b.name || b.kpsType || 'Box';

export const captionFor = (_job, box, shot, note) => {
  const s = shotList(box).find(x => x.key === shot);
  const base = `${boxTitle(box)}: ${s ? s.label.replace(/\s*\(start clockwise\)/, '') : shot}`;
  return note ? `${base}. ${note}` : base;
};
