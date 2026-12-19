import type { StandardTrade } from './types';

/**
 * Taurus's one spelling of a pair: capitals, one space between the parts. "eur/usd", "EURUSD" and
 * "EUR-USD" all become "EUR USD"; "XAU/USD" becomes "XAU USD"; "NAS100" and "US OIL" stay as they are.
 */
export function formatPair(s: string): string {
  const parts = (s ?? '').toUpperCase().trim().split(/[\s/\\\-_.|]+/).filter(Boolean);
  if (parts.length === 1 && /^[A-Z]{6}$/.test(parts[0])) return `${parts[0].slice(0, 3)} ${parts[0].slice(3)}`;
  return parts.join(' ');
}

/** The same pair however it's spelled. */
export const samePair = (a: string, b: string) => formatPair(a).replace(/ /g, '') === formatPair(b).replace(/ /g, '');

/** Each pair once, in Taurus's spelling, first-seen order. */
export const uniquePairs = (pairs: string[]) => [...new Set(pairs.map(formatPair).filter(Boolean))];

export const withPair = (t: StandardTrade): StandardTrade => {
  const p = formatPair(t.currency_pair);
  return p === t.currency_pair ? t : { ...t, currency_pair: p };
};
