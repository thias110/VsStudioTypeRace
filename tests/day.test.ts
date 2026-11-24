import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, isDayKey, localDayKey } from '../src/engine/day.ts';

describe('localDayKey', () => {
  it('uses the local day, not the UTC one', () => {
    // 23:30 UTC on the 23rd is already 00:30 on the 24th in Geneva (winter, UTC+1).
    const late = new Date('2026-11-23T23:30:00Z');
    expect(localDayKey(late, 0)).toBe('2026-11-23');
    expect(localDayKey(late, -60)).toBe('2026-11-24');
    // And the reverse west of UTC: still the 23rd in New York.
    expect(localDayKey(new Date('2026-11-24T03:00:00Z'), 300)).toBe('2026-11-23');
  });

  it('follows summer time (UTC+2)', () => {
    expect(localDayKey(new Date('2026-07-01T22:30:00Z'), -120)).toBe('2026-07-02');
    expect(localDayKey(new Date('2026-07-01T21:30:00Z'), -120)).toBe('2026-07-01');
  });
});

describe('day arithmetic', () => {
  it('adds days across months, years and leap days', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-03-29', 16)).toBe('2026-04-14');
  });

  it('counts whole days, DST included', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-11-24', '2026-11-20')).toBe(-4);
  });

  it('validates day keys', () => {
    expect(isDayKey('2026-11-24')).toBe(true);
    expect(isDayKey('2026-02-30')).toBe(false);
    expect(isDayKey('2026-1-24')).toBe(false);
    expect(isDayKey('2026-11-24T00:00')).toBe(false);
    expect(isDayKey(20261124)).toBe(false);
  });
});
