import { describe, expect, it } from 'vitest';
import { journalLink, parseJournalQuery } from '../journal/journalQuery';
import { applyFilter } from '../analytics/analytics';
import { DIMENSIONS } from '../analytics/dimensions';

describe('journal links', () => {
  it('round-trips filters through the hash', () => {
    const q = { dims: { setup: '3 Touch', trading_session: 'New York' }, from: '2026-11-01', to: '2026-11-30', review: 'pending' as const };
    const link = journalLink(q);
    expect(link.startsWith('#/journal?')).toBe(true);
    expect(parseJournalQuery(link)).toEqual(q);
  });

  it('ignores unknown keys and bad values', () => {
    expect(parseJournalQuery('#/journal?bogus=1&from=yesterday&review=maybe&outcome=win')).toEqual({ dims: {}, outcome: 'win' });
    expect(journalLink({})).toBe('#/journal');
  });

  it('keeps several choices per filter, and any of them matches', () => {
    const q = parseJournalQuery(journalLink({ dims: { currency_pair: 'EUR/USD|GBP/JPY' }, outcome: 'win|loss', trade: 'n:1' }));
    expect(q).toEqual({ dims: { currency_pair: 'EUR/USD|GBP/JPY' }, outcome: 'win|loss', trade: 'n:1' });
    expect(parseJournalQuery('#/journal?review=pending|maybe').review).toBe('pending');
    const ts = ['EUR/USD', 'GBP/JPY', 'AUD/CHF'].map((p, i) => ({ id: String(i), trade_date: '2026-01-01', currency_pair: p, optional: {} }) as unknown as StandardTrade);
    expect(applyFilter(ts, { dims: q.dims }, DIMENSIONS).map((t) => t.currency_pair)).toEqual(['EUR/USD', 'GBP/JPY']);
  });
});

import { plainError } from '../plainError';

describe('plainError', () => {
  it('explains network and server failures, and passes through the server’s own explanations', () => {
    expect(plainError(new TypeError('Failed to fetch'))).toMatch(/internet connection/);
    expect(plainError(new Error('Request failed (HTTP 502).'))).toMatch(/didn't respond/);
    expect(plainError(new Error('This database is not shared with the Tradelens connection.'))).toBe('This database is not shared with the Tradelens connection.');
    expect(plainError(null, 'Fallback')).toBe('Fallback');
  });
});

import { dayChecklist } from '../review/today';
import type { StandardTrade } from '../trades/types';

const trade = (date: string, optional: Record<string, unknown> = {}) => ({ id: date + Math.random(), trade_date: date, optional }) as unknown as StandardTrade;

describe('dayChecklist assessing', () => {
  it('counts pending trades from this and last week only, and skips the daily prompt at weekends', () => {
    // Thu 26 Nov 2026: last week starts Mon 16 Nov.
    const taken = [trade('2026-11-13'), trade('2026-11-16'), trade('2026-11-25'), trade('2026-11-24', { review_status: 'Reviewed' })];
    const d = dayChecklist('2026-11-26', { taken, open: [], moments: [], forecastPairs: undefined, dailyLogged: false, openObjectives: 2 });
    expect([d.toAssess, d.review.summary]).toEqual([2, 'Not reviewed yet · 2 to assess']);
    expect(journalLink({ review: 'pending', from: d.assessFrom })).toBe('#/journal?from=2026-11-16&review=pending');
    expect(dayChecklist('2026-11-28', { taken: [], open: [], moments: [], forecastPairs: undefined, dailyLogged: false, openObjectives: 0 }).left).toBe(0);
  });
});

describe('journalLink base', () => {
  it('gives the same filters under another page', () => {
    const link = journalLink({ dims: { setup: 'Insurance Entry' }, from: '2026-11-01' }, '#/performance');
    expect(link).toBe('#/performance?setup=Insurance+Entry&from=2026-11-01');
    expect(parseJournalQuery(link)).toEqual({ dims: { setup: 'Insurance Entry' }, from: '2026-11-01' });
  });
});
