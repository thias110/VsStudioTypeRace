// Calendar days in the user's time zone, as 'YYYY-MM-DD' keys. Pure: the clock and the
// offset are always passed in, so the tests can pin both (no dependency on the machine's TZ).

const DAY_MS = 86_400_000;
const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Local day of `date`. `offsetMinutes` follows `Date.prototype.getTimezoneOffset` (UTC minus
 * local time: -60 in Geneva in winter, -120 in summer); by default the browser's own offset
 * for that instant, so a session at 00:30 in Geneva counts for that day, not the UTC one.
 */
export function localDayKey(date: Date, offsetMinutes: number = date.getTimezoneOffset()): string {
  const shifted = new Date(date.getTime() - offsetMinutes * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${String(y).padStart(4, '0')}-${m}-${d}`;
}

/** True for a real calendar date written 'YYYY-MM-DD' (rejects 2026-02-30). */
export function isDayKey(x: unknown): x is string {
  if (typeof x !== 'string') return false;
  const m = KEY_RE.exec(x);
  if (!m) return false;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === x;
}

function toUtc(key: string): number {
  const m = KEY_RE.exec(key);
  if (!m) throw new Error(`Jour invalide : ${key}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** The day `n` days after `key` (n may be negative). */
export function addDays(key: string, n: number): string {
  return new Date(toUtc(key) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (positive when b is later). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}
