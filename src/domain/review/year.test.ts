import { describe, expect, it } from 'vitest';
import type { StandardTrade } from '../trades/types';
import { byQuarter, changes, coverage, dataGaps, inReviewWindow, missedReport, plan, reviewYear, riskReport, setupReport, working } from './year';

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

  // 20 IE trades over the year; every other one tagged COD. COD ones mostly lose and get exited late.
  const day = (i: number) => `2026-${String(1 + Math.floor(i / 2)).padStart(2, '0')}-${i % 2 ? '20' : '05'}`;
  const year = () =>
    Array.from({ length: 20 }, (_, i) =>
      i % 2 ? t(day(i), i % 5 === 1 ? 2 : -1, { pre_negative_tags: ['COD'], ...(i % 5 === 1 ? {} : { post_negative_tags: ['late exit'] }) }) : t(day(i), 1, { pre_positive_tags: ['x', 'Strong Impulse'], review_rating: 4 }),
    );

  it('breaks a setup into won/lost with skip and cut rules that are sure enough and realistic', () => {
    const ts = year();
    const r = setupReport(ts, 'IE');
    expect(r).toMatchObject({ n: 20, won: 14, lost: -8, net: 6 });
    expect(r.lossTags[0]).toMatchObject({ tag: 'COD', losers: 8, rLost: -8, kind: 'pre' });
    // Skip COD: avoids 8 losers, gives up 2 winners (+4R), holds in both halves.
    expect(r.whatIfs.find((w) => w.text === 'Skip IE when tagged COD')).toMatchObject({ n: 10, avoidL: 8, lostW: 2, lostR: 4, net: 4, held: true });
    // Cutting early saves 0.6R of each 1R loser, not all of it.
    expect(r.whatIfs.find((w) => w.kind === 'after')).toMatchObject({ n: 8, net: 4.8, lostW: 0 });
    // Fewer than 8 trades behind it: not offered.
    expect(setupReport(ts.slice(0, 10), 'IE').whatIfs.find((w) => w.text.endsWith('COD'))).toBeUndefined();
  });

  it('counts each trade once when rules are applied together', () => {
    const ts = year();
    const r = setupReport(ts, 'IE');
    const skipCod = r.whatIfs.find((w) => w.text === 'Skip IE when tagged COD')!;
    const cut = r.whatIfs.find((w) => w.kind === 'after')!;
    const p = plan([skipCod, cut], ts, []);
    // The cut rule's trades were already skipped: it adds nothing on top, instead of 4.8R more.
    expect(p).toMatchObject({ base: 6, end: 10 });
    expect(p.steps.map((s) => s.delta)).toEqual([4, 0, 0, 0]);
  });

  it('finds what works: tags on winners, quality and size-up rules', () => {
    const w = working(year(), 'IE');
    expect(w.winTags[0]).toMatchObject({ tag: 'Strong Impulse', n: 10, perTrade: 1, without: -0.4 });
    expect(w.quality[0]).toMatchObject({ label: 'High quality (3.5+)', n: 10, r: 10 });
    expect(w.rules.map((x) => x.text)).toContain('Size up IE when tagged Strong Impulse');
  });

  it('reads risk and behaviour: drawdown, streaks and the day after a bad day', () => {
    const ts = [t('2026-02-01', 2), t('2026-02-02', -1), t('2026-02-02', -1.5), t('2026-02-03', -1), t('2026-02-04', 3)];
    const r = riskReport(ts);
    expect(r).toMatchObject({ maxDrawdown: 3.5, longestLosing: 3 });
    expect(r.afterBadDay).toMatchObject({ n: 1, r: -1 });
    expect(r.top5).toBe(5);
  });

  it('reports missed trades with a haircut, a logging-bias flag and only reasons in your control', () => {
    const m = (r: number, reason = 'Hesitation') => t('2026-07-01', r, { trade_status: 'missed', missed_reason: reason, pre_positive_tags: ['Strong Impulse'] });
    const missed = [...Array.from({ length: 8 }, (_, i) => t(`2026-0${i < 4 ? 3 : 9}-0${i + 1}`, 2, { trade_status: 'missed', missed_reason: 'Hesitation', pre_positive_tags: ['Strong Impulse'] })), m(-1), m(3, 'Asleep')];
    const taken = Array.from({ length: 10 }, (_, i) => t('2026-05-01', i < 5 ? 1 : -1));
    const rep = missedReport(missed, taken);
    expect(rep).toMatchObject({ n: 10, left: 19, net: 18 });
    expect(rep.notYours).toMatchObject({ n: 1, r: 3 });
    // Missed IE won 90% vs 50% taken: flagged, and counted at 0.8 × 0.5/0.9.
    expect(rep.setups[0]).toMatchObject({ bias: true, haircut: 0.44 });
    expect(rep.whatIfs[0]).toMatchObject({ text: 'Take IE when tagged Strong Impulse', n: 9, lostW: 1, net: 6.6 });
    expect(rep.reasons.find((x) => x.label === 'Asleep')).toMatchObject({ yours: false });
    expect(missedReport(missed, taken, ['Asleep']).yours.n).toBe(10);
  });

  it('puts missed trades in quarters and spots changes', () => {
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
