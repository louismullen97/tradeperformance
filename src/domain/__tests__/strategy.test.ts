import { describe, expect, it } from 'vitest';
import { evidenceBySource, loserTags, planSuggestions, setupKey, setupTrend, strategySetups, strategyTrades, tagImpact } from '../analytics/strategy';
import { TRADE_FIELDS } from '../fields/registry';
import { coerceValue } from '../validation/coerce';
import { backtestOnly, isTaken, takenOnly, tradeStatus } from '../trades/status';
import type { StandardTrade } from '../trades/types';

let n = 0;
const t = (date: string, r: number, setup: string, opt: Record<string, unknown> = {}): StandardTrade => ({
  id: `s${++n}`, trade_date: date, currency_pair: 'EURUSD', setup, risk_percentage: 0.25, result_r: r,
  profit_loss_percentage: r * 0.25, optional: opt as StandardTrade['optional'],
  source: { kind: 'notion', datasetId: 'ds', datasetName: 'J', recordId: `s${n}`, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
});

// 3 Touch: inline with trend wins, "Closed outside of structure" loses.
const live = [
  ...Array.from({ length: 6 }, (_, i) => t(`2026-0${(i % 6) + 1}-10`, 2, '3 touch', { technical_tags: ['Inline with HTF Trend'], behaviour_tags: ['Followed plan'] })),
  ...Array.from({ length: 4 }, (_, i) => t(`2026-0${i + 1}-20`, -1, '3 Touch', { technical_tags: ['Closed outside of structure'], behaviour_tags: ['FOMO entry'] })),
];
const backtests = [
  ...Array.from({ length: 6 }, (_, i) => t(`2027-01-0${i + 1}`, 1.5, '3 Touch', { trade_status: 'backtest', technical_tags: ['Inline with HTF Trend'] })),
  ...Array.from({ length: 4 }, (_, i) => t(`2027-02-0${i + 1}`, -1, '3 Touch', { trade_status: 'backtest', technical_tags: ['Closed outside of structure'], behaviour_tags: ['FOMO entry'] })),
];
const missed = [t('2026-05-05', 3, '3 Touch', { trade_status: 'missed', missed_reason: 'Hesitation' })];
const other = [t('2026-03-01', 1, 'V-Shapes'), t('2026-03-02', -1, 'V-Shape', { trade_status: 'backtest' }), t('2026-03-03', 1, '')];
const all = [...live, ...backtests, ...missed, ...other];

describe('trade status', () => {
  it('treats blank as taken and keeps backtests out of taken trades', () => {
    expect(tradeStatus(live[0])).toBe('taken');
    expect(tradeStatus(backtests[0])).toBe('backtest');
    expect(isTaken(backtests[0])).toBe(false);
    expect(takenOnly(all)).toHaveLength(live.length + 2);
    expect(backtestOnly(all)).toHaveLength(backtests.length + 1);
  });
  it('recognises Backtest in a Notion Trade Status column', () => {
    const field = TRADE_FIELDS.find((f) => f.key === 'trade_status')!;
    const res = coerceValue({ kind: 'select', name: 'Backtest' }, { id: 'p', name: 'Trade Status', type: 'select' } as never, field);
    expect(res).toMatchObject({ status: 'ok', value: 'backtest' });
  });
});

describe('strategy', () => {
  it('merges spellings of the same setup across journals', () => {
    expect(setupKey('3 touch')).toBe(setupKey('3 Touch'));
    expect(setupKey('V-Shapes')).toBe(setupKey('V-Shape'));
    const setups = strategySetups(all);
    const three = setups.find((s) => s.key === setupKey('3 Touch'))!;
    expect(three.label).toBe('3 Touch');
    expect(three.counts).toEqual({ taken: 10, missed: 1, backtest: 10 });
    expect(setups[0].key).toBe(three.key);
    expect(setups.find((s) => s.key === setupKey('V-Shape'))?.total).toBe(2);
    expect(setups.some((s) => s.key === '')).toBe(false);
  });

  it('filters by source and year, and reports each source apart', () => {
    const key = setupKey('3 Touch');
    expect(strategyTrades(all, { setup: key, statuses: ['taken'], year: null })).toHaveLength(10);
    expect(strategyTrades(all, { setup: key, statuses: ['taken', 'missed', 'backtest'], year: '2027' })).toHaveLength(10);
    const ev = evidenceBySource(strategyTrades(all, { setup: key, statuses: ['taken', 'missed', 'backtest'], year: null }));
    expect(ev.sources.map((s) => s.stats.count)).toEqual([10, 1, 10]);
    expect(ev.combined.count).toBe(21);
    expect(ev.sources[0].stats.netR).toBe(8);
  });

  it('measures tag impact and finds the tags that show up in losers', () => {
    const trades = strategyTrades(all, { setup: setupKey('3 Touch'), statuses: ['taken', 'backtest'], year: null });
    const impacts = tagImpact(trades);
    const inline = impacts.find((i) => i.tag === 'Inline with HTF Trend')!;
    expect(inline.with.count).toBe(12);
    expect(inline.lowSample).toBe(false);
    expect(inline.inWinners).toBe(1);
    expect(inline.inLosers).toBe(0);
    expect(inline.liftR).toBeGreaterThan(2);
    const leaks = loserTags(impacts);
    expect(leaks.map((l) => l.tag)).toEqual(expect.arrayContaining(['Closed outside of structure', 'FOMO entry']));
    expect(leaks.every((l) => l.inLosers > l.inWinners)).toBe(true);
  });

  it('only suggests rules from tags with enough evidence', () => {
    const trades = strategyTrades(all, { setup: setupKey('3 Touch'), statuses: ['taken', 'backtest'], year: null });
    const s = planSuggestions('3 Touch', tagImpact(trades));
    expect(s.find((x) => x.kind === 'require')?.tag).toBe('Inline with HTF Trend');
    // FOMO entry has 8 trades — under the 10-trade threshold, so no rule yet.
    expect(s.some((x) => x.tag === 'FOMO entry')).toBe(false);
    expect(planSuggestions('3 Touch', tagImpact(live))).toEqual([]);
  });

  it('groups results by quarter or year', () => {
    const trades = strategyTrades(all, { setup: setupKey('3 Touch'), statuses: ['taken', 'backtest'], year: null });
    expect(setupTrend(trades, 'year').map((r) => r.period)).toEqual(['2026', '2027']);
    expect(setupTrend(trades).map((r) => r.period)).toEqual(['2026 Q1', '2026 Q2', '2027 Q1']);
  });
});
