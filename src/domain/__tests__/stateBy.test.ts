import { describe, expect, it } from 'vitest';
import { goodStates, stateBy, wonAnyway } from '../analytics/psychology';
import type { StandardTrade } from '../trades/types';

let n = 0;
const t = (setup: string, r: number, psychology_tags: string[], extra: Record<string, unknown> = {}) =>
  ({ id: `p${++n}`, trade_date: '2026-12-01', setup, result_r: r, optional: { psychology_tags, ...extra } }) as unknown as StandardTrade;

describe('stateBy', () => {
  it('splits each setup into clear-headed and poor-state trades', () => {
    const trades = [t('3 Touch', 2, ['Calm']), t('3 Touch', 1, ['Calm']), t('3 Touch', -1, ['FOMO']), t('V-Shape', -1, ['FOMO', 'Calm']), t('V-Shape', -1, ['FOMO']), t('V-Shape', 1, [], {}), t('V-Shape', 2, ['Calm'], { trade_status: 'missed' })];
    const good = goodStates(trades);
    expect([...good]).toEqual(['Calm']);
    const rows = stateBy(trades, (x) => x.setup, good);
    expect(rows.map((r) => [r.key, r.trades, Math.round(r.goodShare * 100), r.goodR, r.poorR, r.commonPoor])).toEqual([
      ['3 Touch', 3, 67, 1.5, -1, 'FOMO'],
      ['V-Shape', 2, 0, null, -1, 'FOMO'],
    ]);
  });
  it('judges a feeling by its meaning, not by whether it paid, and flags caution feelings that won anyway', () => {
    const trades = [t('3 Touch', 2, ['FOMO']), t('3 Touch', 1, ['FOMO']), t('3 Touch', -1, ['Patient']), t('3 Touch', -1, ['Revenge trading'])];
    expect([...goodStates(trades)]).toEqual(['Patient']);
    expect(wonAnyway(trades).map((r) => [r.tag, r.taken, r.avgR])).toEqual([['FOMO', 2, 1.5]]);
  });
});
