// Dimensions are stored as integer sixteenths of an inch so sums are exact.
// Entry accepts what installers actually write:
//   75   75 1/2   75-1/2   75.5   6' 3 1/2"   6'3-1/2   6-3 1/2 (feet-inches with a dash only when ' is given)
// parseDim returns { value, note } or { error }. value is sixteenths. note is set when the entry
// was not an exact sixteenth (decimals), so the UI can show what it rounded to.

export const PER_INCH = 16;

const FRACTION = /^(\d+)\s*\/\s*(\d+)$/;

function parseInches(s) {
  s = s.trim().replace(/["”″]|in(ches)?$/i, '').trim();
  if (!s) return { value: 0 };
  // decimal inches
  if (/^\d*\.\d+$|^\d+\.$/.test(s)) {
    const exact = Number(s) * PER_INCH;
    const value = Math.round(exact);
    return { value, note: Math.abs(exact - value) > 1e-9 ? `${s}" rounded to ${formatDim(value)}` : undefined };
  }
  // whole + fraction: "75 1/2", "75-1/2", "1/2"
  const m = s.match(/^(\d+)?(?:[\s-]+)?(\d+\s*\/\s*\d+)?$/);
  if (!m || (!m[1] && !m[2])) return { error: `Can't read "${s}"` };
  let value = m[1] ? Number(m[1]) * PER_INCH : 0;
  if (m[2]) {
    const [, n, d] = m[2].match(FRACTION).map(Number);
    if (!d || n >= d) return { error: `Bad fraction ${m[2]}` };
    const exact = (n / d) * PER_INCH;
    if (!Number.isInteger(exact)) {
      const r = Math.round(exact);
      return { value: value + r, note: `${m[2]} rounded to nearest 1/16` };
    }
    value += exact;
  }
  return { value };
}

export function parseDim(input) {
  if (input == null) return { value: null };
  let s = String(input).trim().toLowerCase().replace(/[’′]/g, "'").replace(/\s+/g, ' ');
  if (!s) return { value: null };
  const feet = s.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft)\s*-?\s*(.*)$/);
  if (feet) {
    const r = parseInches(feet[2] || '0');
    if (r.error) return r;
    const exact = Number(feet[1]) * 12 * PER_INCH;
    const ft = Math.round(exact);
    return { value: ft + r.value, note: r.note || (ft !== exact ? 'Decimal feet rounded to 1/16' : undefined) };
  }
  return parseInches(s);
}

function gcd(a, b) { return b ? gcd(b, a % b) : a; }

// 1214 -> 75 7/8"   (inches only; KPS forms are in inches)
export function formatDim(v, { unit = true } = {}) {
  if (v == null || Number.isNaN(v)) return '';
  const neg = v < 0; v = Math.abs(v);
  const whole = Math.floor(v / PER_INCH), rem = v % PER_INCH;
  let s = String(whole);
  if (rem) { const g = gcd(rem, PER_INCH); s = whole ? `${whole} ${rem / g}/${PER_INCH / g}` : `${rem / g}/${PER_INCH / g}`; }
  return (neg ? '-' : '') + s + (unit ? '"' : '');
}

// 1214 -> 6' 3 7/8"
export function formatFtIn(v) {
  if (v == null) return '';
  const ft = Math.floor(v / (12 * PER_INCH)), rest = v - ft * 12 * PER_INCH;
  return ft ? `${ft}' ${formatDim(rest)}` : formatDim(rest);
}

export const sum = vals => vals.reduce((a, b) => a + (b || 0), 0);

// Typed text -> stored dim { v, raw, note?, error? }
export function toDim(raw) {
  const r = parseDim(raw);
  const out = { v: r.error ? null : r.value ?? null, raw: raw ?? '' };
  if (r.note) out.note = r.note;
  if (r.error) out.error = r.error;
  return out;
}
