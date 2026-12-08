import { describe, expect, it } from 'vitest';
import { DEFAULT_BOXES, loadBoxes, payoffRatio, STAT_BOXES, winLossRatio } from '../dashboard/statBoxes';
import { performance } from '../analytics/analytics';

const store = (v: string | null) => ({ getItem: () => v });

describe('dashboard stat boxes', () => {
  it('loads saved boxes in order, dropping unknown and repeated keys', () => {
    expect(loadBoxes(store(JSON.stringify({ boxes: ['streaks', 'nope', 'net_r', 'streaks'] })))).toEqual(['streaks', 'net_r']);
    expect(loadBoxes(store(JSON.stringify({ boxes: [] })))).toEqual([]);
  });

  it('falls back to the default when nothing or junk is saved', () => {
    expect(loadBoxes(store(null))).toEqual(DEFAULT_BOXES);
    expect(loadBoxes(store('{not json'))).toEqual(DEFAULT_BOXES);
  });

  it('works out the ratios and renders every box without trades', () => {
    const p = performance([]);
    expect(winLossRatio({ ...p, wins: 6, losses: 4 })).toBe(1.5);
    expect(winLossRatio({ ...p, wins: 6, losses: 0 })).toBeNull();
    expect(payoffRatio({ ...p, avgWinR: 2, avgLossR: -1 })).toBe(2);
    expect(payoffRatio({ ...p, avgWinR: 2, avgLossR: null })).toBeNull();
    for (const b of STAT_BOXES) expect(b.show(p).value).toBeTruthy();
  });
});
