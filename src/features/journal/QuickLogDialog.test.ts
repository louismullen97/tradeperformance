import { describe, expect, it } from 'vitest';
import type { StandardTrade } from '../../domain/trades/types';
import { localJournal } from './QuickLogDialog';

describe('Log trade without Notion', () => {
  it('offers every field, with pairs and tags already used as choices', () => {
    const t = { currency_pair: 'GBPUSD', setup: 'Breakout', optional: { pre_positive_tags: ['Clean trend'] } } as unknown as StandardTrade;
    const cols = localJournal([t, { ...t, currency_pair: 'EURUSD' }]);
    expect(cols.currency_pair.options).toEqual(['EURUSD', 'GBPUSD']);
    expect(cols.pre_positive_tags).toMatchObject({ type: 'multi_select', options: ['Clean trend'] });
    expect(cols.setup).toMatchObject({ type: 'select', options: ['Breakout'] });
    expect(cols.trade_status.options).toContain('Missed');
    expect(cols.technical_tags).toBeUndefined();
    expect(cols.trade_notes).toBeDefined();
  });
});
