import { describe, it, expect } from 'vitest';
import { comingSabbath, sydneyDateParts, yearForDayMonth, parseLooseDate } from '../../src/prefill/sabbath.js';

const at = (iso) => new Date(iso);

describe('comingSabbath', () => {
  it('Friday 23:30 Sydney gives the next day', () => {
    // Fri 11 Dec 2026 23:30 AEDT (+11)
    expect(comingSabbath(at('2026-12-11T12:30:00Z'))).toEqual({
      iso: '2026-12-12', day: '12', month: 'December', year: 2026,
    });
  });

  it('Saturday 00:10 Sydney gives today', () => {
    expect(comingSabbath(at('2026-12-11T13:10:00Z')).iso).toBe('2026-12-12');
  });

  it('Saturday 22:00 Sydney gives today', () => {
    expect(comingSabbath(at('2026-12-12T11:00:00Z')).iso).toBe('2026-12-12');
  });

  it('Sunday gives the coming Saturday', () => {
    expect(comingSabbath(at('2026-12-12T23:30:00Z')).iso).toBe('2026-12-19'); // Sun 13 Dec 10:30
  });

  it('is Saturday-correct across the October DST start (Sun 4 Oct 2026)', () => {
    expect(comingSabbath(at('2026-10-02T02:00:00Z')).iso).toBe('2026-10-03'); // Fri, AEST
    expect(comingSabbath(at('2026-10-03T12:00:00Z')).iso).toBe('2026-10-03'); // Sat 22:00 AEST
    expect(comingSabbath(at('2026-10-04T01:00:00Z')).iso).toBe('2026-10-10'); // Sun 12:00 AEDT
    expect(comingSabbath(at('2026-10-09T12:30:00Z')).iso).toBe('2026-10-10'); // Fri 23:30 AEDT
  });

  it('is Saturday-correct across the April DST end (Sun 4 Apr 2027)', () => {
    expect(comingSabbath(at('2027-04-02T12:30:00Z')).iso).toBe('2027-04-03'); // Fri 23:30 AEDT
    expect(comingSabbath(at('2027-04-03T11:00:00Z')).iso).toBe('2027-04-03'); // Sat 22:00 AEDT
    expect(comingSabbath(at('2027-04-04T02:00:00Z')).iso).toBe('2027-04-10'); // Sun 12:00 AEST
    expect(comingSabbath(at('2027-04-09T13:30:00Z')).iso).toBe('2027-04-10'); // Fri 23:30 AEST
  });

  it('uses Sydney, not UTC: Friday in UTC but Saturday in Sydney is today', () => {
    const now = at('2026-12-11T20:00:00Z');
    expect(now.getUTCDay()).toBe(5);
    expect(comingSabbath(now).iso).toBe('2026-12-12');
  });

  it('rolls into the next year and month', () => {
    expect(comingSabbath(at('2026-12-30T01:00:00Z'))).toEqual({
      iso: '2027-01-02', day: '2', month: 'January', year: 2027,
    });
  });
});

describe('sydneyDateParts', () => {
  it('reports Sydney calendar parts and weekday', () => {
    expect(sydneyDateParts(at('2026-12-11T20:00:00Z'))).toEqual({
      year: 2026, month: 12, day: 12, weekday: 6,
    });
  });
});

describe('yearForDayMonth', () => {
  it('picks next year for early January late in December', () => {
    expect(yearForDayMonth('2', 'January', at('2026-12-30T01:00:00Z'))).toBe(2027);
  });

  it('picks last year for late December early in January', () => {
    expect(yearForDayMonth('26', 'December', at('2027-01-02T01:00:00Z'))).toBe(2026);
  });

  it('keeps the current year for ordinary dates', () => {
    expect(yearForDayMonth('12', 'December', at('2026-12-11T01:00:00Z'))).toBe(2026);
    expect(yearForDayMonth('23', 'May', at('2026-05-20T01:00:00Z'))).toBe(2026);
    expect(yearForDayMonth('3', 'July', at('2026-03-01T01:00:00Z'))).toBe(2026);
  });

  it('falls back to the current Sydney year for unparseable input', () => {
    expect(yearForDayMonth('', '', at('2026-12-11T01:00:00Z'))).toBe(2026);
    expect(yearForDayMonth('x', 'Smarch', at('2026-12-11T01:00:00Z'))).toBe(2026);
  });
});

describe('parseLooseDate', () => {
  const ref = at('2026-12-02T01:00:00Z');
  const d = (iso) => ({ iso, year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)), day: Number(iso.slice(8)) });

  it('reads the formats bulletins and subjects use', () => {
    expect(parseLooseDate('December 12th', ref)).toEqual(d('2026-12-12'));
    expect(parseLooseDate('12 December', ref)).toEqual(d('2026-12-12'));
    expect(parseLooseDate('DEC 05', ref)).toEqual(d('2026-12-05'));
    expect(parseLooseDate('Sabbath 12 December', ref)).toEqual(d('2026-12-12'));
    expect(parseLooseDate('1st of December', ref)).toEqual(d('2026-12-01'));
    expect(parseLooseDate('Sept 3rd', ref)).toEqual(d('2026-09-03'));
  });
  it('uses an explicit year', () => {
    expect(parseLooseDate('26th September 2026', ref)).toEqual(d('2026-09-26'));
    expect(parseLooseDate('September 26, 2025', ref)).toEqual(d('2025-09-26'));
  });
  it('reads d/m/yyyy, with or without a leading zero', () => {
    expect(parseLooseDate('12/12/2026', ref)).toEqual(d('2026-12-12'));
    expect(parseLooseDate('Bulletin 5/12/2026', ref)).toEqual(d('2026-12-05'));
    expect(parseLooseDate('05/12/2026', ref)).toEqual(d('2026-12-05'));
  });
  it('picks the year nearest the reference date, rolling Dec into Jan', () => {
    expect(parseLooseDate('January 2nd', at('2026-12-30T01:00:00Z'))).toEqual(d('2027-01-02'));
    expect(parseLooseDate('December 26', at('2027-01-02T01:00:00Z'))).toEqual(d('2026-12-26'));
  });
  it('returns null for impossible or missing dates', () => {
    expect(parseLooseDate('February 30th', ref)).toBeNull();
    expect(parseLooseDate('32 December', ref)).toBeNull();
    expect(parseLooseDate('31/13/2026', ref)).toBeNull();
    expect(parseLooseDate('December', ref)).toBeNull();
    expect(parseLooseDate('Hello', ref)).toBeNull();
    expect(parseLooseDate('', ref)).toBeNull();
    expect(parseLooseDate(undefined, ref)).toBeNull();
  });
});
