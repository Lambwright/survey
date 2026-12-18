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
