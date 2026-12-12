import { describe, expect, it } from 'vitest';
import { tagGaps } from '../analytics/edge';
import type { StandardTrade } from '../trades/types';

let n = 0;
const t = (kind: string, r: number, tags: string[]) => ({ id: `g${++n}`, trade_date: '2026-12-01', setup: '3 Touch', result_r: r, optional: { analysed_as: kind, pre_positive_tags: tags } }) as unknown as StandardTrade;

describe('tagGaps', () => {
  it('finds tags on winning missed and backtested trades that the taken ones rarely have', () => {
    const trades = [
      ...Array.from({ length: 4 }, () => t('Backtest', 2, ['Positioning', 'London open'])),
      t('Missed', 1, ['Positioning']),
      t('Missed', -1, ['Choppy']),
      ...Array.from({ length: 4 }, () => t('Taken', 1, ['Positioning'])),
      t('Taken', -1, ['London open']),
    ];
    const gaps = tagGaps(trades);
    expect(gaps.map((g) => [g.tag, Math.round(g.offShare * 100), Math.round(g.takenShare * 100)])).toEqual([['London open', 80, 20]]);
  });
  it('says nothing without both sides', () => {
    expect(tagGaps([t('Taken', 1, ['A'])])).toEqual([]);
  });
});
