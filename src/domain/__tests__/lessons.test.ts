import { describe, expect, it } from 'vitest';
import { lessonExamples, lessonStage } from '../lessons/lessons';
import type { StandardTrade } from '../trades/types';

let n = 0;
const t = (r: number, opt: Record<string, unknown>): StandardTrade => ({
  id: `l${++n}`, trade_date: `2026-12-${String(n).padStart(2, '0')}`, currency_pair: 'EURUSD', setup: '2 Touch', risk_percentage: 0.25, result_r: r,
  profit_loss_percentage: r * 0.25, optional: opt as StandardTrade['optional'],
  source: { kind: 'notion', datasetId: 'ds', datasetName: 'J', recordId: `l${n}`, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
});

describe('lessons', () => {
  it('pools taken, missed and backtest examples by name, ignoring case and open trades', () => {
    const name = "Don't take two touches";
    const trades = [
      t(-1, { lessons: [name] }),
      t(0.4, { lessons: ["don't take two touches ", 'Other'] }),
      t(-1, { lessons: [name], trade_status: 'missed' }),
      t(-1, { lessons: [name], trade_status: 'backtest' }),
      t(0, { lessons: [name], trade_status: 'open' }),
      t(2, { lessons: ['Other'] }),
    ];
    const ex = lessonExamples(name, trades);
    expect(ex.trades).toHaveLength(4);
    expect(ex.groups.map((g) => [g.label, g.trades.length, g.r])).toEqual([['Taken', 2, -0.6], ['Missed', 1, -1], ['Backtests', 1, -1]]);
    expect(ex.r).toBe(-2.6);
  });
  it('reads loose stage names', () => {
    expect(['Rule', 'idea', 'Webinar note', 'In progress', ''].map(lessonStage)).toEqual(['Rule', 'Note', 'Note', 'Draft', 'Draft']);
  });
});
