import { describe, expect, it } from 'vitest';
import type { StandardTrade } from '../trades/types';
import { blankRow, blankWeekend, compare, score, stepFor, weekOf } from './weekend';

const t = (date: string, pair: string, status = 'taken') => ({ trade_date: date, currency_pair: pair, optional: { trade_status: status } }) as unknown as StandardTrade;

describe('weekend forecast', () => {
  it('forecasts next week from Friday to Sunday, scores this week Monday to Thursday', () => {
    expect(weekOf(new Date(2026, 11, 18))).toBe('2026-12-21'); // Fri
    expect(weekOf(new Date(2026, 11, 20))).toBe('2026-12-21'); // Sun
    expect(weekOf(new Date(2026, 11, 21))).toBe('2026-12-21'); // Mon
    expect(weekOf(new Date(2026, 11, 24))).toBe('2026-12-21'); // Thu
    expect([18, 19, 20, 22].map((d) => stepFor(new Date(2026, 11, d)))).toEqual([0, 1, 2, 3]);
  });
  it('compares your read with Mark', () => {
    const r = { ...blankRow('eurusd'), bias: 'Long' as const };
    expect(r.pair).toBe('EUR USD');
    expect(compare(r)).toBe('mine');
    expect(compare({ ...r, mark: { bias: 'Long', note: '' } })).toBe('agree');
    expect(compare({ ...r, mark: { bias: 'Short', note: '' } })).toBe('different');
    expect(compare(blankRow('GBP JPY', true))).toBe('missed');
  });
  it('scores only pairs that gave a setup, and taken trades in that week', () => {
    const w = blankWeekend('2026-12-21');
    w.rows = [
      { ...blankRow('EUR USD'), bias: 'Long', mark: { bias: 'Long', note: '' }, setupCame: true },
      { ...blankRow('GBP JPY', true), setupCame: true },
      { ...blankRow('AUD USD'), bias: 'Short', setupCame: false },
    ];
    const trades = [t('2026-12-22', 'EURUSD'), t('2026-12-23', 'GBP/JPY', 'missed'), t('2026-12-29', 'EUR USD')];
    expect(score(w, trades)).toEqual({ came: 2, mine: 1, mark: 2, taken: 1 });
  });
});
