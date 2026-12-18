// KPS Remodel Scope Form (Fillable_Remodel_Scope_Form_2026_fixed.pdf): our names -> PDF field names.
// Mapped by matching each widget's rectangle to the printed label beside it (nearest.mjs).
// Box 1 = Primary (no suffix), box 2 = Connecting 1 ("_2"), box 3 = Connecting 2 ("_3").
// Radio groups expose options "Y" and "N" (widget states /0 and /1).

export const header = {
  storeNo: 'STORE',
  cityState: 'CITYST',
  date: 'Date',
  wmTech: 'WM Tech',
  wmTechPhone: 'WM Tech Phone',
  serviceTechName: 'Service Tech Name',
  serviceTechNo: 'Service Tech',
};

const boxText = {
  descType: 'Box DescType',
  intFinish: 'INT Finish',
  extFinish: 'EXT Finish',
  kysorSerial: 'KYSOR Serial',
  floorExtFinish: 'FLOOR EXT Finish',
  coveBaseFinish: 'Cove Base Y  N  Finish',
  wallThick: 'Wall Thick',
  intWidth: 'INT Width',
  intLength: 'INT Length',
  intHeight: 'INT Height',
  extHeight: 'EXT Height',
  windowLength: 'Are Windows Present Y N  If yes Length',
  windowHeight: 'Height',
  windowHeightFromFloor: 'Height form floor',
  offsetDepth: 'If yes what is the depth to clear for offset',
  curbHeightInt: 'Curb Height INT',
  curbHeightExt: 'Curb Height EXT',
  bollardDistance: 'Bollards Location INT  EXT  Distance from wall to center of Bollard or Goal Post',
};

// Generic names Foxit gave these; meaning confirmed by position.
const oddText = [
  { floorIntFinish: 'Text3', doorWidth: 'Text1', doorHeight: 'Text2' },
  { floorIntFinish: 'Text4', doorWidth: 'Text5', doorHeight: 'Text6' },
  { floorIntFinish: 'Text7', doorWidth: 'Text8', doorHeight: 'Text9' },
];

const boxYN = {
  coveBase: 'Group1',
  windows: 'Group2',
  concealedTops: 'Group3',
  jambGuardsNeedReplacing: 'Group4',
  offsetsNeeded: 'Group5',
  curbsPresent: 'Group6',
  bollardsAtDoor: 'Group7',
  bollardsCoreDrilled: 'Group8', // printed "Core Drilled or Bolted: Y / N"
};

const boxChecks = {
  doorSlide: 'Door Slide',
  doorHinge: 'Door Hinge',
  doorLeft: 'Door Left',
  doorRight: 'Door Right',
  doorRollSeal: 'Door Roll Seal',
  bollardsInt: 'Bollards INT',
  bollardsExt: 'Bollards EXT',
};

const sfx = i => (i === 0 ? '' : `_${i + 1}`);
const suffixAll = (m, i) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v + sfx(i)]));

export const boxes = [0, 1, 2].map(i => ({
  text: { ...suffixAll(boxText, i), ...oddText[i] },
  yn: suffixAll(boxYN, i),
  checks: suffixAll(boxChecks, i),
}));

export const YES = 'Y';
export const NO = 'N';
