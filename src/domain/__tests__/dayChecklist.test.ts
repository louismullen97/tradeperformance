import { describe, expect, it } from 'vitest';
import type { Moment } from '../moments/moments';
import { dayChecklist } from '../review/today';

const moment = (type: Moment['type'], extra: Partial<Moment> = {}) => ({ id: type, type, loggedAt: '2026-12-10T09:00', emotions: [], ...extra }) as unknown as Moment;
const base = { taken: [], open: [], moments: [], forecastPairs: null, dailyLogged: false, openObjectives: 0 };

describe('dayChecklist', () => {
  it('marks a weekday with no forecast, no review and an unreflected Moment', () => {
    const d = dayChecklist('2026-12-10', { ...base, moments: [moment('Watching'), moment('Took'), moment('Avoided', { outcome: 'Good skip' })] });
    expect(d.forecast).toEqual({ need: true, done: false, summary: 'Not written yet' });
    expect(d.moment).toEqual({ need: true, done: false, summary: '3 today · 1 to reflect on' });
    expect(d.review).toEqual({ need: true, done: false, summary: 'Not reviewed yet' });
    expect(d.trade).toEqual({ need: false, done: false, summary: 'None today' });
    expect(d.left).toBe(3);
  });

  it('asks nothing of a weekend, and shows only the pair count once forecast', () => {
    const d = dayChecklist('2026-12-12', { ...base, forecastPairs: 4 });
    expect(d.forecast).toEqual({ need: false, done: true, summary: '4 pairs' });
    expect([d.review.need, d.left]).toEqual([false, 0]);
    expect(dayChecklist('2026-12-12', base).forecast.need).toBe(false);
  });

  it('shows nothing for the forecast until it is known', () => {
    expect(dayChecklist('2026-12-10', { ...base, forecastPairs: undefined }).forecast).toEqual({ need: false, done: false, summary: '' });
  });
});
