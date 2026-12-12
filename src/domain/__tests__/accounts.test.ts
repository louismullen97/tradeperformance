import { describe, expect, it } from 'vitest';
import { accountProgress, allAccounts, limitStatus, percentFixes, suspectRules, watchedAccounts, type AccountProfile } from '../accounts/accounts';
import type { StandardTrade } from '../trades/types';

const trade = (date: string, pl: number, account: string): StandardTrade =>
  ({ id: `${date}${pl}${account}`, trade_date: date, currency_pair: 'EURUSD', setup: 'x', risk_percentage: 0.5, result_r: pl / 0.5, profit_loss_percentage: pl, optional: { account }, source: { kind: 'notion', datasetId: 'ds' } }) as unknown as StandardTrade;
const profile = (o: Partial<AccountProfile>): AccountProfile => ({ id: 'a', name: 'FTMO 100k', type: 'Challenge', startingBalance: 100000, profitTarget: 10, maxDrawdown: 10, dailyLossLimit: 5, maxTradesPerDay: null, maxRiskPerTrade: null, allowedSessions: [], drawdownType: null, status: 'Active', startDate: null, consistencyRule: null, minTradingDays: null, deadline: null, otherRules: [], source: { kind: 'notion', datasetId: 'acc', datasetName: 'Accounts', recordId: 'a' }, ...o });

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
  it('tracks consistency, trading days and the deadline', () => {
    // Days: +3, +1 → best day 75% of the +4 profit.
    const ts = [trade('2026-12-01', 3, 'FTMO 100k'), trade('2026-12-02', 1, 'FTMO 100k')];
    const p = accountProgress('FTMO 100k', profile({ consistencyRule: 20, minTradingDays: 4, deadline: '2026-12-18' }), ts, '2026-12-08');
    expect(p.bestDayShare).toBeCloseTo(75);
    expect(p.consistent).toBe(false);
    expect(p.tradingDays).toBe(2);
    expect(p.daysProgress).toBeCloseTo(0.5);
    expect(p.daysLeft).toBe(10);
    expect(accountProgress('FTMO 100k', profile({ consistencyRule: 80 }), ts, '2026-12-08').consistent).toBe(true);
  });
  it('lists accounts from trades without a profile, closed ones last', () => {
    const list = allAccounts([profile({ status: 'Failed' })], trades, '2026-12-08');
    expect(list.map((a) => [a.name, a.profile ? 'profile' : 'none'])).toEqual([['Personal', 'none'], ['FTMO 100k', 'profile']]);
  });
  it('checks today against max trades, risk and sessions, warning from 75% of a limit', () => {
    const t = (risk: number, session: string, status?: string) => ({ ...trade('2026-12-08', -0.5, 'FTMO 100k'), id: `${risk}${session}${status}`, risk_percentage: risk, optional: { account: 'FTMO 100k', trading_session: session, trade_status: status ?? 'taken' } }) as StandardTrade;
    const day = [t(0.5, 'London'), t(1, 'Asia'), t(0.5, 'New York', 'open'), t(0.5, 'London', 'missed')];
    const p = accountProgress('FTMO 100k', profile({ dailyLossLimit: 4, maxTradesPerDay: 4, maxRiskPerTrade: 0.5, allowedSessions: ['London', 'New York'] }), day, '2026-12-08');
    expect([p.todayTrades, p.tradesUsed, p.oversized, p.offSession]).toEqual([3, 0.75, 1, 1]);
    expect(limitStatus(p)).toEqual({ level: 'breached', parts: ['1% of 4% daily loss', '3 of 4 trades', '1 over max risk', '1 outside your sessions'] });
    const clean = accountProgress('FTMO 100k', profile({ dailyLossLimit: 4, maxTradesPerDay: 4 }), day, '2026-12-08');
    expect(limitStatus(clean).level).toBe('warning');
    expect(limitStatus(accountProgress('FTMO 100k', profile({ dailyLossLimit: 4, maxTradesPerDay: 5 }), day, '2026-12-08')).level).toBe('ok');
  });
  it('watches active accounts with rules, the one nearest a limit first', () => {
    const list = allAccounts([profile({ name: 'Calm', maxTradesPerDay: 10 }), profile({ name: 'FTMO 100k', dailyLossLimit: 1.6 }), profile({ name: 'Old', status: 'Closed' })], trades, '2026-12-08');
    expect(watchedAccounts(list).map((a) => [a.name, a.status.level])).toEqual([['FTMO 100k', 'warning'], ['Calm', 'ok']]);
  });
  it('leaves percent rules over 100% out of the bars and offers what they probably meant', () => {
    // 1080 typed into a Notion % column reads as 108000%; 30 as 3000%.
    const bad = profile({ profitTarget: 108000, dailyLossLimit: 3000 });
    expect(suspectRules(bad).map((r) => r.key)).toEqual(['profitTarget', 'dailyLossLimit']);
    const p = accountProgress('FTMO 100k', bad, trades, '2026-12-08');
    expect(p.targetProgress).toBeNull();
    expect(p.dailyUsed).toBeNull();
    expect(p.drawdownUsed).toBeCloseTo(0.45);
    expect(limitStatus(p).parts).toEqual([]);
    expect(percentFixes(108000, true, 100000)).toEqual([{ kind: 'amount', amount: 1080, value: 1.08 }]);
    expect(percentFixes(3000, true, 100000)).toEqual([
      { kind: 'typed', amount: 30, value: 30 },
      { kind: 'amount', amount: 30, value: 0.03 },
    ]);
    expect(percentFixes(8000, false, 100000)).toEqual([{ kind: 'amount', amount: 8000, value: 8 }]);
    expect(percentFixes(8000, false, null)).toEqual([]);
  });
});
