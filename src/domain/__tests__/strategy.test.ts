import { describe, expect, it } from 'vitest';
import { hasTags, onPlan, planTagRefs, setupKey, setupTrend, strategySetups, strategyTrades, suggestedTags, tagResults } from '../analytics/strategy';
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
  });

  it('ranks tags by expectancy, leaves psychology out, and narrows by chosen tags', () => {
    const trades = strategyTrades(all, { setup: setupKey('3 Touch'), statuses: ['taken', 'backtest'], year: null });
    const withMood = [...trades, ...Array.from({ length: 3 }, () => t('2026-06-01', 1, '3 Touch', { psychology_tags: ['Calm'] }))];
    const rows = tagResults(withMood);
    expect(rows.slice(0, 2).map((r) => r.tag)).toEqual(['Followed plan', 'Inline with HTF Trend']);
    expect(rows[1]).toMatchObject({ groupKey: 'technical', lowSample: false });
    expect(rows[1].stats.count).toBe(12);
    expect(rows.at(-1)!.stats.avgR).toBe(-1);
    expect(rows.some((r) => r.groupKey === 'psychology')).toBe(false);
    const chosen = [{ groupKey: 'technical', tag: 'Closed outside of structure' }];
    expect(trades.filter((x) => hasTags(x, chosen))).toHaveLength(8);
    expect(tagResults(trades.filter((x) => hasTags(x, chosen))).map((r) => r.tag)).toEqual(expect.arrayContaining(['FOMO entry']));
  });

  it('groups results by quarter or year', () => {
    const trades = strategyTrades(all, { setup: setupKey('3 Touch'), statuses: ['taken', 'backtest'], year: null });
    expect(setupTrend(trades, 'year').map((r) => r.period)).toEqual(['2026', '2027']);
    expect(setupTrend(trades).map((r) => r.period)).toEqual(['2026 Q1', '2026 Q2', '2027 Q1']);
  });
});

describe('trading plan', () => {
  const touch = strategyTrades(all, { setup: '3 touch', statuses: ['taken', 'missed', 'backtest'], year: null });
  it('suggests tags with 10+ trades that pay, and resolves saved names to their group', () => {
    expect(suggestedTags(touch).map((r) => r.tag)).toEqual(['Inline with HTF Trend']);
    const refs = planTagRefs(touch, ['Inline with HTF Trend', 'Followed plan', 'Gone']);
    expect(refs.map((r) => r.groupKey)).toEqual(['technical', 'behaviour']);
    expect(touch.filter((x) => onPlan(x, refs))).toHaveLength(6);
    expect(onPlan(touch[0], refs.slice(0, 1))).toBe(true);
  });
  it('reads a ticked Trading plan checkbox as Yes', () => {
    const field = TRADE_FIELDS.find((f) => f.key === 'trading_plan')!;
    expect(coerceValue({ kind: 'checkbox', checked: true }, { id: 'p', name: 'Trading plan', type: 'checkbox' } as never, field)).toMatchObject({ value: 'Yes' });
    expect(coerceValue({ kind: 'checkbox', checked: false }, { id: 'p', name: 'Trading plan', type: 'checkbox' } as never, field).status).toBe('empty');
  });
});
