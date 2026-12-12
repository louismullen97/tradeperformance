import { describe, expect, it } from 'vitest';
import { matchPair, pairOptions } from '../../ui/PairPicker';

describe('pair picker', () => {
  const pairs = ['EURUSD', 'GBPUSD', 'AUDUSD', 'GBP/JPY', 'USDJPY'];
  it('offers pairs containing what is typed, the ones starting with it first', () => {
    expect(pairOptions('gbpu', pairs)).toEqual(['GBPUSD']);
    expect(pairOptions('usd', pairs)).toEqual(['USDJPY', 'EURUSD', 'GBPUSD', 'AUDUSD']);
    expect(pairOptions('', pairs, 2)).toEqual(['EURUSD', 'GBPUSD']);
  });
  it('snaps a typed pair to the journal spelling', () => {
    expect(matchPair('gbp jpy', pairs)).toBe('GBP/JPY');
    expect(matchPair('xauusd', pairs)).toBe('xauusd');
  });
});
