import { describe, expect, it } from 'vitest';
import { psychologyBreakdown } from '../analytics/psychology';
import { likeForLike, pastPeriods, periodRange, shiftPeriod } from '../analytics/review';
import type { StandardTrade } from '../trades/types';
import { mistakePatterns, weeksIn } from '../review/mistakes';
import { markPublished, markWeekReviewed, reviewedWeeks, weekStreak } from '../review/tradeReview';

let n = 0;
const t = (r: number, opt: Record<string, unknown>): StandardTrade => ({
  id: `p${++n}`, trade_date: '2026-11-02', currency_pair: 'EURUSD', setup: 'A', risk_percentage: 0.25, result_r: r,
  profit_loss_percentage: r * 0.25, optional: opt as StandardTrade['optional'],
  source: { kind: 'notion', datasetId: 'ds', datasetName: 'J', recordId: `p${n}`, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
});

describe('review periods', () => {
  it('lists the year so far, newest first, with trades per period', () => {
    const trades = [{ trade_date: '2026-11-03', result_r: 2 }, { trade_date: '2026-11-20', result_r: -1 }, { trade_date: '2026-02-01', result_r: 1 }];
    const months = pastPeriods('month', '2026-12-13', trades);
    expect(months.map((m) => m.start)).toEqual(['2026-12-01', '2026-11-01', '2026-10-01', '2026-09-01', '2026-08-01', '2026-07-01', '2026-06-01', '2026-05-01', '2026-04-01', '2026-03-01', '2026-02-01', '2026-01-01']);
    expect(months[1]).toMatchObject({ trades: 2, netR: 1 });
    expect(pastPeriods('quarter', '2026-12-13', trades)).toHaveLength(4);
    // 1 Jan 2026 is a Thursday: the first week starts 29 Dec 2025.
    expect(pastPeriods('week', '2026-01-07', trades).map((w) => w.start)).toEqual(['2026-01-05', '2025-12-29']);
  });

  it('computes week, month and quarter ranges', () => {
    expect(periodRange('week', '2026-11-26')).toMatchObject({ start: '2026-11-23', end: '2026-11-29' });
    expect(periodRange('month', '2026-11-26')).toMatchObject({ start: '2026-11-01', end: '2026-11-30', label: 'November 2026' });
    expect(periodRange('quarter', '2026-11-26')).toMatchObject({ start: '2026-10-01', end: '2026-12-31', label: 'Q4 2026' });
  });
  it('shifts across year boundaries', () => {
    expect(shiftPeriod('month', '2026-01-15', -1)).toBe('2025-12-01');
    expect(periodRange('quarter', shiftPeriod('quarter', '2026-02-10', -1)).label).toBe('Q4 2025');
    expect(shiftPeriod('week', '2026-11-26', 1)).toBe('2026-11-30');
  });
});

describe('psychology', () => {
  const trades = [
    t(2, { psychology_tags: ['Felt calm'], execution_rating: 5 }),
    t(1.5, { psychology_tags: ['Felt calm'], execution_rating: 4 }),
    t(-1, { psychology_tags: ['FOMO'], execution_rating: 2 }),
    t(2, { psychology_tags: ['Fear of losing'], trade_status: 'missed' }),
    t(3, { psychology_tags: ['Fear of losing'], trade_status: 'missed' }),
    t(-1, { psychology_tags: ['Fear of losing', 'FOMO'], execution_rating: 3 }),
  ];
  it('counts wins, losses and missed per tag', () => {
    const rows = psychologyBreakdown(trades);
    const fear = rows.find((r) => r.tag === 'Fear of losing')!;
    expect(fear).toMatchObject({ taken: 1, losses: 1, missed: 2 });
    expect(fear.missedShare).toBeCloseTo(2 / 3);
    expect(rows.find((r) => r.tag === 'Felt calm')).toMatchObject({ wins: 2, winRate: 1, avgR: 1.75 });
  });
});

describe('likeForLike', () => {
  const dec = periodRange('month', '2026-12-12');
  const nov = periodRange('month', '2026-11-01');
  it('cuts the prior month to the same days while the month is running', () => {
    expect(likeForLike(dec, nov, '2026-12-12')).toMatchObject({ start: '2026-11-01', end: '2026-11-12', days: 12 });
  });
  it('uses the whole prior month once the month is over', () => {
    expect(likeForLike(nov, periodRange('month', '2026-10-01'), '2026-12-12')).toMatchObject({ end: '2026-10-31', days: null });
  });
  it('never runs past the end of a shorter prior month', () => {
    expect(likeForLike(periodRange('month', '2027-03-01'), periodRange('month', '2027-02-01'), '2027-03-30').end).toBe('2027-02-28');
  });
});

describe('mistake patterns', () => {
  const loss = t(-1, {});
  const missedWin = t(2.5, { trade_status: 'missed' });
  const win = t(3, {});
  const log = {
    'week:2026-10-26': [{ tag: 'Revenge trade' }],
    'week:2026-11-02': [{ tag: 'Revenge trade', tradeId: loss.id }, { tag: 'Moved my stop', tradeId: win.id }],
    'week:2026-11-16': [{ tag: 'Revenge trade' }, { tag: 'Hesitated', tradeId: missedWin.id }],
    'week:2026-10-05': [{ tag: 'Revenge trade' }, { tag: 'Hesitated' }],
  };
  it('lays mistakes out by week with their cost and the change from last period', () => {
    expect(weeksIn({ start: '2026-11-01', end: '2026-11-30' })).toEqual(['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    const { weeks, rows } = mistakePatterns(log, { start: '2026-11-01', end: '2026-11-30' }, { start: '2026-10-01', end: '2026-10-31' }, [loss, missedWin, win]);
    expect(weeks).toHaveLength(6);
    expect(rows.map((r) => r.tag)).toEqual(['Revenge trade', 'Hesitated', 'Moved my stop']);
    // The week of 26 Oct overlaps both months: it counts in November and isn't counted again as last period.
    expect(rows[0]).toMatchObject({ perWeek: [1, 1, 0, 1, 0, 0], total: 3, prevTotal: 1, costR: -1, repeating: true });
    expect(rows[1]).toMatchObject({ total: 1, prevTotal: 1, costR: -2.5, repeating: false });
    expect(rows[2]).toMatchObject({ costR: 0 });
  });
});

describe('weeks reviewed', () => {
  it('counts the streak back from a week, including weeks whose review page was created', () => {
    const m = new Map<string, string>();
    const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as Storage;
    markWeekReviewed('week:2026-11-30', storage);
    markPublished('week:2026-11-23', storage);
    markPublished('month:2026-11-01', storage);
    markWeekReviewed('week:2026-11-09', storage);
    const weeks = reviewedWeeks(storage);
    expect(weeks.has('month:2026-11-01')).toBe(false);
    expect(weekStreak(weeks, '2026-11-30')).toBe(2);
    expect(weekStreak(weeks, '2026-11-09')).toBe(1);
    expect(weekStreak(weeks, '2026-12-07')).toBe(0);
  });
});
