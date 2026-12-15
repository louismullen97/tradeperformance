import { describe, expect, it } from 'vitest';
import { emptyDaily } from '../review/daily';
import { ALL_SECTIONS, sharedDay } from '../review/sharedDay';
import type { StandardTrade } from '../trades/types';

const t = (r: number) => ({ currency_pair: 'EURUSD', setup: '3 Touch', result_r: r, profit_loss_percentage: 2.4, risk_percentage: 1, optional: { direction: 'Long', account: 'FTMO 100k', trade_notes: 'Waited' }, source: { kind: 'notion', recordId: 'p1' } }) as unknown as StandardTrade;

describe('a published daily review', () => {
  it('keeps R and scores but never money or the account', () => {
    const d = sharedDay('2027-01-05', [t(2), t(-1)], [], { ...emptyDaily('2027-01-05'), performanceScore: 8 }, [], ALL_SECTIONS);
    expect(d).toMatchObject({ netR: 1, count: 2, won: 1, performanceScore: 8 });
    expect(d.trades?.[0]).toMatchObject({ pair: 'EURUSD', direction: 'Long', notes: 'Waited', pageId: 'p1' });
    expect(JSON.stringify(d)).not.toMatch(/FTMO|2\.4|profit|risk/);
  });
  it('leaves out the sections switched off', () => {
    const d = sharedDay('2027-01-05', [t(2)], [t(1)], emptyDaily('2027-01-05'), [], { trades: false, missed: true, psych: false, notes: false });
    expect(d.trades).toBeUndefined();
    expect(d.psych).toBeUndefined();
    expect(d.notes).toBeUndefined();
    expect(d.missed).toHaveLength(1);
  });
});
