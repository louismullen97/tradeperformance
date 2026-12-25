import { describe, expect, it } from 'vitest';
import { periodRange, shiftPeriod } from '../analytics/review';
import { periodBounds } from '../goals/goals';
import { weekNumber, weekOf } from '../weekend/weekend';

// Into 2027: the week of Mon 28 Dec 2026 – Sun 3 Jan 2027 straddles the new year.
describe('year rollover', () => {
  it('keeps weeks, months and years whole across 31 Dec → 1 Jan', () => {
    expect(periodRange('week', '2027-01-01')).toMatchObject({ start: '2026-12-28', end: '2027-01-03' });
    expect(periodRange('week', shiftPeriod('week', '2026-12-30', 1))).toMatchObject({ start: '2027-01-04', end: '2027-01-10' });
    expect(periodRange('month', shiftPeriod('month', '2026-12-15', 1))).toMatchObject({ start: '2027-01-01', end: '2027-01-31' });
    expect(periodBounds('month', '2027-01-02')).toEqual({ start: '2027-01-01', end: '2027-01-31' });
    expect(weekNumber('2026-12-28')).toBe(53);
    expect(weekNumber('2027-01-04')).toBe(1);
    expect(weekOf(new Date(2027, 0, 1))).toBe('2027-01-04'); // a Friday forecasts the coming week
  });
});
