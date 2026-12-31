import { describe, expect, it } from 'vitest';
import type { StandardTrade } from './types';
import { followUpsDue } from './followUps';

const trade = (id: string, closed: string, status = 'closed') =>
  ({ id, trade_date: closed, currency_pair: 'EURUSD', setup: 'X', result_r: 1, profit_loss_percentage: 1, risk_percentage: 1, optional: { date_closed: closed, trade_status: status }, source: {} }) as unknown as StandardTrade;

describe('post-trade charts', () => {
  it('asks at close, 3 days and a week on, one stage at a time, until answered', () => {
    const t = trade('a', '2026-12-28');
    const stage = (today: string, marks = {}) => followUpsDue([t], today, marks).map((x) => x.stage.key);
    expect(stage('2026-12-28')).toEqual(['close']);
    expect(stage('2026-12-30', { 'a:close': 'done' })).toEqual([]);
    expect(stage('2026-12-31', { 'a:close': 'done' })).toEqual(['3d']);
    expect(stage('2027-01-04', { 'a:close': 'done' })).toEqual(['1w']); // a missed 3-day ask gives way to the week
    expect(stage('2027-01-04', { 'a:close': 'done', 'a:1w': 'skipped' })).toEqual([]);
    expect(stage('2026-12-28', { a: 'done' })).toEqual([]); // answered by the older after-chart ask
    expect(stage('2027-02-01')).toEqual([]); // too old to ask
  });
});
