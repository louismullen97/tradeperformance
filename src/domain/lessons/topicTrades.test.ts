import { describe, expect, it } from 'vitest';
import type { StandardTrade } from '../trades/types';
import { ruleSample, topicTrades, tradeTagNames } from './topicTrades';

let n = 0;
const t = (r: number, mgmt: string[], status = 'taken', entry: string[] = []) =>
  ({ id: `t${n++}`, trade_date: `2026-12-${String(10 + n).padStart(2, '0')}`, currency_pair: `P${n}`, setup: '3 Touch', result_r: r, risk_percentage: 1, profit_loss_percentage: r, optional: { trade_status: status, direction: 'Long', 'custom:Management signals': mgmt, 'custom:Entry trigger': entry }, source: { datasetId: 'd', kind: 'notion', recordId: String(n) } }) as unknown as StandardTrade;

describe('topic trades', () => {
  const trades = [t(2, ['Low Test & Bullish Retrace']), t(1, ['low test & bullish retrace']), t(-1, ['Low Test & Bullish Retrace']), t(-1, []), t(-1, [], 'taken', ['Doji']), t(3, ['Low Test & Bullish Retrace'], 'backtest'), t(2, ['Low Test & Bullish Retrace'], 'open')];
  it('matches linked tags however they are spelled, and compares with and without', () => {
    const r = topicTrades(trades, ['Low Test & Bullish Retrace']);
    expect(r.trades.length).toBe(4); // open trade left out
    expect(r.evidence.taken.with).toMatchObject({ n: 3, winRate: 2 / 3 });
    expect(r.evidence.taken.with.avgR).toBeCloseTo(2 / 3);
    expect(r.evidence.taken.without).toMatchObject({ n: 2, winRate: 0, avgR: -1 });
    expect(r.evidence.backtest.with.n).toBe(1);
    expect(r.management).toBe(true);
    expect(ruleSample(r.evidence)).toBe(4);
  });
  it('puts pinned trades first, and knows an entry tag is not management', () => {
    const r = topicTrades(trades, ['Doji'], [trades[0].id]);
    expect(r.trades.map((x) => x.id)).toEqual([trades[0].id, trades[4].id]);
    expect(r.management).toBe(false);
    expect(tradeTagNames(trades)).toEqual(['Doji', 'Low Test & Bullish Retrace']);
  });
});
