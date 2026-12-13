import { describe, expect, it } from 'vitest';
import { pairRange } from './forecast';

const page = ['The day', 'Calm open', '', 'Pair #1) AUDJPY – Long', 'Setups: RE', 'plan a', '', 'Pair #2) AUD/JPY – Long', 'plan b', '', 'Pair #3) EURUSD', 'plan c'];

describe('deleting one pair from a forecast page', () => {
  it('takes the pair heading up to the next pair', () => {
    expect(pairRange(page, 1, 'AUD/JPY')).toEqual([7, 10]);
    expect(pairRange(page, 2, 'EURUSD')).toEqual([10, 12]);
  });
  it('stops at day notes added after the pair', () => {
    expect(pairRange([...page.slice(3, 6), 'The day', 'later notes'], 0, 'AUDJPY')).toEqual([0, 3]);
  });
  it('refuses when the page no longer has that pair there', () => {
    expect(pairRange(page, 1, 'EURUSD')).toBeNull();
    expect(pairRange(page, 9, 'AUDJPY')).toBeNull();
  });
});
