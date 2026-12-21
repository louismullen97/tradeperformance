import { describe, expect, it } from 'vitest';
import { dedupeTrades } from './dedupe';
import type { StandardTrade } from './types';

const t = (id: string, ds: string, pair: string, status: string | null, tags: string[] = []): StandardTrade =>
  ({ id, trade_date: '2026-03-02', currency_pair: pair, setup: 'RRE', risk_percentage: 1, result_r: 2, profit_loss_percentage: 2,
    optional: { trade_status: status, direction: 'Long', 'custom_tag:Entry': tags }, source: { datasetId: ds } }) as unknown as StandardTrade;

describe('dedupeTrades', () => {
  it('drops a project copy of a journal trade and keeps its tags', () => {
    const out = dedupeTrades([t('p1', 'rre', 'GBP USD', 'backtest', ['Retest']), t('j1', 'journal', 'GBP/USD', null, ['Impulse'])]);
    expect(out.map((x) => x.id)).toEqual(['j1']);
    expect(out[0].optional['custom_tag:Entry']).toEqual(['Impulse', 'Retest']);
  });
  it('counts a test held by two projects once, keeps same-dataset re-entries', () => {
    const out = dedupeTrades([t('a1', 'a', 'AUDNZD', 'backtest'), t('a2', 'a', 'AUDNZD', 'backtest'), t('b1', 'b', 'AUD/NZD', 'backtest')]);
    expect(out.map((x) => x.id)).toEqual(['a1', 'a2']);
  });
  it('counts a journal trade copied into two tests once, even where a test has no Direction', () => {
    const noDir = { ...t('b1', 'b', 'EURAUD', 'backtest'), optional: { trade_status: 'backtest' } } as StandardTrade;
    expect(dedupeTrades([t('a1', 'a', 'EUR AUD', 'backtest'), t('j1', 'journal', 'EUR/AUD', null), noDir]).map((x) => x.id)).toEqual(['j1']);
  });
  it('keeps a missed and a taken trade on the same day', () => {
    expect(dedupeTrades([t('j1', 'journal', 'EURUSD', null), t('j2', 'journal', 'EURUSD', 'missed')])).toHaveLength(2);
  });
});
