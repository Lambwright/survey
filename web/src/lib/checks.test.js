import { describe, it, expect } from 'vitest';
import { runChecks, lineupMath, layoutDoorCount } from './checks.js';
import { newJob, newBox, newLineup, newSegment, newOpening } from './model.js';
import { toDim } from './dims.js';
import { deadlines, fmtTime } from './deadline.js';

const d = toDim;

function lineup(ro, overlap, pieces) {
  const l = newLineup();
  l.roWidth = d(ro); l.roHeight = d('74'); l.overlap = d(overlap);
  l.segments = pieces.map(([k, w]) => ({ ...newSegment(k), width: d(w) }));
  return l;
}

describe('lineup math', () => {
  it('six 94" sections against a 566" opening is flagged, not hidden', () => {
    const l = lineup('566', '0', Array.from({ length: 6 }, () => ['door', '94']));
    const m = lineupMath(l);
    expect(m.total).toBe(564 * 16);
    expect(m.diff).toBe(-2 * 16);
    const job = newJob(); const b = newBox(); b.lineups = [l]; job.boxes = [b];
    expect(runChecks(job).some(c => c.id === `l:${l.id}:sum` && /short by 2"/.test(c.msg))).toBe(true);
  });
  it('frame flange overlap: segments = RO + 2 x overlap passes', () => {
    const l = lineup('90', '1', [['frame', '2'], ['door', '30'], ['gap', '1'], ['door', '30'], ['gap', '1'], ['door', '26'], ['frame', '2']]);
    expect(lineupMath(l).diff).toBe(0);
  });
  it('layout count', () => {
    expect(layoutDoorCount('4-3-3')).toBe(10);
    expect(layoutDoorCount('3 3 3 3 3 3')).toBe(18);
  });
});

describe('box and door checks', () => {
  it('exterior lower than interior blocks', () => {
    const job = newJob(); const b = newBox(); b.intHeight = d('132'); b.extHeight = d('130'); job.boxes = [b];
    expect(runChecks(job).find(c => c.id === `box:${b.id}:height`).level).toBe('block');
  });
  it('door taller than box blocks; bollards need mount', () => {
    const job = newJob(); const b = newBox(); b.intHeight = d('100');
    const o = newOpening(); o.height = d('108'); o.width = d('72'); o.bollards = true; b.openings = [o]; job.boxes = [b];
    const ids = runChecks(job).map(c => c.id);
    expect(ids).toContain(`o:${o.id}:fitsh`);
    expect(ids).toContain(`o:${o.id}:bollmount`);
  });
});

describe('door size, offsets and the questions the forms leave out', () => {
  const setup = (box, door) => { const job = newJob(), b = newBox(), o = newOpening(); Object.assign(o, { type: 'swing' }, door); Object.assign(b, { openings: [o] }, box); job.boxes = [b];
    const c = runChecks(job); return { b, o, level: id => c.find(x => x.id === id)?.level }; };
  it('asks for the door itself, and spots a door and opening that match or are swapped', () => {
    let s = setup({}, { width: d('62'), height: d('95') });
    expect(s.level(`o:${s.o.id}:doorsize`)).toBe('block');
    s = setup({}, { width: d('62'), height: d('96 3/4'), doorWidth: d('62'), doorHeight: d('95 11/16') });
    expect(s.level(`o:${s.o.id}:doorsize`)).toBeUndefined();
    expect(s.level(`o:${s.o.id}:doorWidth:same`)).toBe('warn');
    expect(s.level(`o:${s.o.id}:doorHeight:small`)).toBe('warn');
  });
  it('offsets: "Not sure" is an answer, blank is not', () => {
    let s = setup({}, { offsetsNeeded: 'unsure' });
    expect(s.level(`o:${s.o.id}:offsets`)).toBeUndefined();
    expect(s.level(`o:${s.o.id}:offsetdepth`)).toBeUndefined();
    expect(s.level(`o:${s.o.id}:offsetsunsure`)).toBe('warn');
    s = setup({}, {});
    expect(s.level(`o:${s.o.id}:offsets`)).toBe('block');
  });
  it('a box with no door blocks; a connecting box only warns', () => {
    let s = setup({ openings: [] });
    expect(s.level(`box:${s.b.id}:nodoors`)).toBe('block');
    s = setup({ openings: [], role: 'connecting' });
    expect(s.level(`box:${s.b.id}:nodoors`)).toBe('warn');
  });
  it('surveys saved before these questions existed still open, and are asked them', () => {
    const s = setup({ topThick: undefined, battens: undefined, dropCeiling: undefined }, { doorWidth: undefined, doorHeight: undefined, clearLeft: undefined });
    for (const k of ['topThick', 'battens', 'dropCeiling']) expect(s.level(`box:${s.b.id}:${k}`)).toBe('block');
    expect(s.level(`o:${s.o.id}:clear`)).toBe('block');
  });
  it('heights that do not add up are flagged', () => {
    expect((s => s.level(`box:${s.b.id}:heightsum`))(setup({ intHeight: d('120 13/16'), extHeight: d('124 3/4'), topThick: d('4') }))).toBeUndefined();
    expect((s => s.level(`box:${s.b.id}:heightsum`))(setup({ intHeight: d('120 13/16'), extHeight: d('128'), topThick: d('4') }))).toBe('warn');
  });
});

describe('deadline', () => {
  it('3 pm Central less 30 min shows as 1:30 pm in BC (winter)', () => {
    const { submitBy } = deadlines('2026-12-03', 30);
    expect(fmtTime(submitBy, 'America/Vancouver')).toMatch(/12:30|1:30/);
    expect(submitBy.toISOString()).toBe('2026-12-03T20:30:00.000Z');
  });
  it('handles daylight time', () => {
    expect(deadlines('2026-07-15', 0).kps.toISOString()).toBe('2026-07-15T20:00:00.000Z');
  });
});
