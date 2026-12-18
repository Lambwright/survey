import { describe, it, expect } from 'vitest';
import { parseDim, formatDim, formatFtIn } from './dims.js';

const v = s => parseDim(s).value;

describe('parseDim', () => {
  it('reads whole and fractional inches', () => {
    expect(v('75')).toBe(75 * 16);
    expect(v('75 1/2')).toBe(75 * 16 + 8);
    expect(v('75-1/2')).toBe(75 * 16 + 8);
    expect(v('72 1/2"')).toBe(72 * 16 + 8);
    expect(v('107 3/4')).toBe(107 * 16 + 12);
    expect(v('3/16')).toBe(3);
    expect(v('60 3/8')).toBe(60 * 16 + 6);
  });
  it('reads feet and inches', () => {
    expect(v("6' 3 1/2\"")).toBe(75 * 16 + 8);
    expect(v("6'3-1/2")).toBe(75 * 16 + 8);
    expect(v("47'")).toBe(564 * 16);
  });
  it('rounds decimals and says so', () => {
    const r = parseDim('208.42');
    expect(r.value).toBe(Math.round(208.42 * 16));
    expect(r.note).toMatch(/rounded/);
    expect(parseDim('75.5').note).toBeUndefined();
  });
  it('does not accept metric', () => {
    expect(parseDim('1830mm').error).toBeTruthy();
  });
  it('rejects junk', () => {
    expect(parseDim('abc').error).toBeTruthy();
    expect(parseDim('5/4').error).toBeTruthy();
    expect(parseDim('').value).toBeNull();
  });
});

describe('formatDim', () => {
  it('reduces fractions', () => {
    expect(formatDim(75 * 16 + 8)).toBe('75 1/2"');
    expect(formatDim(60 * 16 + 6)).toBe('60 3/8"');
    expect(formatDim(4)).toBe('1/4"');
    expect(formatDim(96, { unit: false })).toBe('6');
    expect(formatFtIn(75 * 16 + 14)).toBe("6' 3 7/8\"");
  });
  it('round-trips', () => {
    for (let x = 0; x < 2000; x += 7) expect(v(formatDim(x))).toBe(x);
  });
});
