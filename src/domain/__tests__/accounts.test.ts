import { describe, expect, it } from 'vitest';
import { accountProgress, allAccounts, type AccountProfile } from '../accounts/accounts';
import type { StandardTrade } from '../trades/types';

const trade = (date: string, pl: number, account: string): StandardTrade =>
  ({ id: `${date}${pl}${account}`, trade_date: date, currency_pair: 'EURUSD', setup: 'x', risk_percentage: 0.5, result_r: pl / 0.5, profit_loss_percentage: pl, optional: { account }, source: { kind: 'notion', datasetId: 'ds' } }) as unknown as StandardTrade;
const profile = (o: Partial<AccountProfile>): AccountProfile => ({ id: 'a', name: 'FTMO 100k', type: 'Challenge', startingBalance: 100000, profitTarget: 10, maxDrawdown: 10, dailyLossLimit: 5, drawdownType: null, status: 'Active', startDate: null, source: { kind: 'notion', datasetId: 'acc', datasetName: 'Accounts', recordId: 'a' }, ...o });

// +4, then -3 (peak 4, now 1), then today -1.5 → net -0.5, drawdown from peak 4.5
const trades = [trade('2026-12-01', 4, 'FTMO 100k'), trade('2026-12-02', -3, 'FTMO 100k, Personal'), trade('2026-12-08', -1.5, 'FTMO 100k'), trade('2026-12-08', 2, 'Personal')];

describe('account progress', () => {
  it('measures target, trailing drawdown and today against the limits', () => {
    const p = accountProgress('FTMO 100k', profile({}), trades, '2026-12-08');
    expect(p.trades).toBe(3);
    expect(p.netPct).toBeCloseTo(-0.5);
    expect(p.netAmount).toBeCloseTo(-500);
    expect(p.drawdownPct).toBeCloseTo(4.5);
    expect(p.drawdownUsed).toBeCloseTo(0.45);
    expect(p.todayPct).toBeCloseTo(-1.5);
    expect(p.dailyUsed).toBeCloseTo(0.3);
    expect(p.targetProgress).toBeCloseTo(-0.05);
  });
  it('counts a static drawdown only below the starting balance, and ignores trades before the start date', () => {
    expect(accountProgress('FTMO 100k', profile({ drawdownType: 'Static' }), trades, '2026-12-08').drawdownPct).toBeCloseTo(0.5);
    expect(accountProgress('FTMO 100k', profile({ startDate: '2026-12-02' }), trades, '2026-12-08').trades).toBe(2);
  });
  it('lists accounts from trades without a profile, closed ones last', () => {
    const list = allAccounts([profile({ status: 'Failed' })], trades, '2026-12-08');
    expect(list.map((a) => [a.name, a.profile ? 'profile' : 'none'])).toEqual([['Personal', 'none'], ['FTMO 100k', 'profile']]);
  });
});
