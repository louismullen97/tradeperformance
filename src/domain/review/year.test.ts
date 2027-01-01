import { describe, expect, it } from 'vitest';
import type { StandardTrade } from '../trades/types';
import { byQuarter, changes, coverage, dataGaps, inReviewWindow, missedReport, reviewYear, setupReport } from './year';

let n = 0;
const t = (date: string, r: number, o: Record<string, unknown> = {}, setup = 'IE') =>
  ({ id: `t${n++}`, trade_date: date, setup, result_r: r, currency_pair: 'EURUSD', optional: { trade_status: 'taken', timeframe: 'H4', pre_positive_tags: ['x'], ...o }, source: {} }) as unknown as StandardTrade;

describe('year review', () => {
  it('finds untagged and incomplete trades and scores coverage', () => {
    const ts = [t('2026-03-01', 1), t('2026-03-02', -1, { pre_positive_tags: [], timeframe: '' }), t('2026-03-03', 2, { trade_status: 'missed', missed_reason: 'Hesitation' }), t('2026-03-04', 0, { trade_status: 'missed' })];
    const g = Object.fromEntries(dataGaps(ts).map((x) => [x.key, x.trades.length]));
    expect(g).toMatchObject({ 'taken-tags': 1, 'taken-tf': 1, 'missed-reason': 1, 'missed-tags': 0 });
    expect(coverage(ts, dataGaps(ts), 'taken')).toMatchObject({ total: 2, complete: 1 });
  });

  it('breaks a setup into won/lost and proposes skip rules that count the winners given up', () => {
    const cod = { pre_negative_tags: ['COD'] };
    const both = { pre_negative_tags: ['COD', 'weak'] };
    const ts = [t('2026-05-01', -1, both), t('2026-05-02', -1, both), t('2026-05-03', -1, both), t('2026-05-04', 2, cod), t('2026-05-05', 3), t('2026-05-06', 2)];
    const r = setupReport(ts, 'IE');
    expect(r).toMatchObject({ n: 6, won: 7, lost: -3, net: 4 });
    expect(r.lossTags[0]).toMatchObject({ tag: 'COD', losers: 3, rLost: -3, kind: 'pre' });
    const best = r.whatIfs[0];
    expect(best).toMatchObject({ text: 'Skip IE when tagged weak', avoidL: 3, lostW: 0, net: 3 });
    expect(r.whatIfs.find((w) => w.text.endsWith('COD'))).toMatchObject({ avoidL: 3, lostW: 1, lostR: 2, net: 1 });
  });

  it('reports missed trades with take rules, quarters and changes', () => {
    const m = (r: number) => t('2026-07-01', r, { trade_status: 'missed', missed_reason: 'Hesitation', pre_positive_tags: ['Strong Impulse'] });
    const rep = missedReport([m(2), m(1.5), m(-1)]);
    expect(rep).toMatchObject({ n: 3, left: 3.5, net: 2.5 });
    expect(rep.whatIfs[0]).toMatchObject({ text: 'Take IE when tagged Strong Impulse', net: 2.5, lostW: 1 });
    const q2 = Array.from({ length: 6 }, (_, i) => t(`2026-05-0${i + 1}`, 1));
    const q3 = [t('2026-08-01', -1), t('2026-08-02', -1)];
    expect(byQuarter([...q2, ...q3]).map((q) => q.n)).toEqual([0, 6, 2, 0]);
    expect(changes([...q2, ...q3], []).map((c) => c.text)[0]).toMatch(/Q3: IE trades fell 67%/);
  });

  it('opens the year that just ended from mid-December through January', () => {
    expect([reviewYear('2026-12-20'), reviewYear('2027-01-05'), reviewYear('2027-06-01')]).toEqual([2026, 2026, 2026]);
    expect([inReviewWindow('2026-12-20'), inReviewWindow('2027-01-31'), inReviewWindow('2027-02-01')]).toEqual([true, true, false]);
  });
});

describe('missed trade dot', () => {
  it('is complete with tags, setup and reason, even at 0R', async () => {
    const { missedGaps } = await import('./year');
    expect(missedGaps(t('2026-01-01', 1.5, { trade_status: 'missed', missed_reason: 'Hesitation' }))).toEqual([]);
    expect(missedGaps(t('2026-01-01', 0, { trade_status: 'missed', missed_reason: 'Hesitation' }))).toEqual([]);
    expect(missedGaps(t('2026-01-01', 0, { trade_status: 'missed', pre_positive_tags: [] }, ''))).toEqual(['tags', 'setup', 'missed reason']);
  });
});
