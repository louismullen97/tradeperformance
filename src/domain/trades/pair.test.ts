import { describe, expect, it } from 'vitest';
import { formatPair, samePair, uniquePairs } from './pair';

describe('formatPair', () => {
  it('writes every pair as "EUR USD"', () => {
    expect(['eur/usd', 'EURUSD', 'EUR-USD', ' eur  usd ', 'EUR_USD'].map(formatPair)).toEqual(Array(5).fill('EUR USD'));
    expect(formatPair('XAU/USD')).toBe('XAU USD');
    expect(formatPair('NATGAS/USD')).toBe('NATGAS USD');
  });
  it('leaves indices and commodities alone', () => {
    expect(['NAS100', 'JP225', 'US OIL', 'S&P500', 'DE40'].map(formatPair)).toEqual(['NAS100', 'JP225', 'US OIL', 'S&P500', 'DE40']);
  });
  it('lists each pair once', () => {
    expect(uniquePairs(['EUR/USD', 'EUR USD', 'eurusd', 'GBP AUD', 'GBP/AUD', ''])).toEqual(['EUR USD', 'GBP AUD']);
    expect(samePair('AUD/NZD', 'audnzd')).toBe(true);
  });
});
