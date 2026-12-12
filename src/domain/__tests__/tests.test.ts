import { describe, expect, it } from 'vitest';
import { filterString, markBacktests, testResults, testVerdict } from '../tests/tests';
import type { StandardTrade } from '../trades/types';

let n = 0;
const t = (setup: string, r: number, opt: Record<string, unknown> = {}): StandardTrade => ({
  id: `t${++n}`, trade_date: `2026-11-${String(n).padStart(2, '0')}`, currency_pair: 'EURUSD', setup, risk_percentage: 0.25, result_r: r,
  profit_loss_percentage: r * 0.25, optional: opt as StandardTrade['optional'],
  source: { kind: 'notion', datasetId: 'ds', datasetName: 'J', recordId: `t${n}`, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
});

describe('tests', () => {
  it('splits matching trades into backtests and live, against the goal', () => {
    const filter = filterString({ dims: { setup: '3 Touch' } });
    expect(filter).toBe('setup=3+Touch');
    const res = testResults({ filter, goal: 4 }, [
      t('3 Touch', 2, { trade_status: 'backtest' }),
      t('3 Touch', -1, { trade_status: 'backtest' }),
      t('3 Touch', 1),
      t('3 Touch', 0, { trade_status: 'open' }),
      t('3 Touch', -1, { trade_status: 'missed' }),
      t('2 Touch', 3, { trade_status: 'backtest' }),
    ]);
    expect([res.backtests.length, res.bt.netR, res.live.length, res.lv.netR, res.progress]).toEqual([2, 1, 1, 1, 0.5]);
  });
  it('marks rows of a Backtests database as backtests unless they say otherwise', () => {
    const rows = [t('3 Touch', 1), t('3 Touch', 1, { trade_status: 'missed' })];
    expect(markBacktests(rows, 'Backtests').map((x) => x.optional.trade_status)).toEqual(['backtest', 'missed']);
    expect(markBacktests(rows, 'Journal')).toBe(rows);
  });
  it('reads loose verdicts', () => {
    expect(['Adopted', 'dropped', 'Keep testing', 'Running', ''].map(testVerdict)).toEqual(['Adopt', 'Drop', 'Keep testing', null, null]);
  });
});
