// KPS (Fort Worth) closes 5 pm Central; Ben needs the package by 3 pm Central to follow up.
// The installer sees "submit by" in store local time = 3 pm Central minus Ben's review buffer.
export const KPS_TZ = 'America/Chicago';
export const KPS_DUE_HOUR = 15;

// Offset (minutes) of tz from UTC at a given instant.
function tzOffset(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(date).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return (asUtc - date.getTime()) / 60000;
}

// Wall-clock time in tz -> Date (handles daylight saving).
export function zoned(dateStr, hour, minute, tz) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour, minute);
  let t = guess - tzOffset(new Date(guess), tz) * 60000;
  t = guess - tzOffset(new Date(t), tz) * 60000; // second pass settles DST edges
  return new Date(t);
}

export function deadlines(dateStr, bufferMin = 30) {
  if (!dateStr) return null;
  const kps = zoned(dateStr, KPS_DUE_HOUR, 0, KPS_TZ);
  return { kps, submitBy: new Date(kps.getTime() - bufferMin * 60000) };
}

export const fmtTime = (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d);

export function countdown(to, now = new Date()) {
  const ms = to - now;
  const late = ms < 0, a = Math.abs(ms);
  const h = Math.floor(a / 3.6e6), m = Math.floor((a % 3.6e6) / 6e4);
  const s = h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${String(m).padStart(2, '0')}m`;
  return { late, text: late ? `${s} late` : `${s} left`, ms };
}
