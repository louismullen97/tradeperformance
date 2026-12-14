import { describe, expect, it } from 'vitest';
import { analysedTrades, parseSelection } from '../../features/performance/PerformanceTabs';
import type { StrategyTest } from '../tests/tests';
import type { StandardTrade } from '../trades/types';

let n = 0;
const t = (setup: string, trade_status?: string, datasetId = 'journal') => ({ id: `a${++n}`, trade_date: '2026-12-01', setup, result_r: 1, optional: { trade_status }, source: { datasetId } }) as unknown as StandardTrade;
const test = (id: string, setup: string) => ({ id, title: setup, filter: `setup=${encodeURIComponent(setup)}` }) as StrategyTest;

describe('Analyse selection', () => {
  const all = [t('2 Touch'), t('2 Touch', 'missed'), t('2 Touch', 'backtest'), t('3 Touch', 'backtest'), t('V-Shape', 'backtest'), t('3 Touch', 'open')];
  const tests = [test('t2', '2 Touch'), test('t3', '3 Touch'), test('tv', 'V-Shape')];

  it('mixes taken and backtested trades, each labelled with its kind', () => {
    const out = analysedTrades(all, { modes: ['taken', 'backtest'], tests: [] }, tests);
    expect(out.map((x) => [x.setup, x.optional.analysed_as, x.optional.trade_status])).toEqual([
      ['2 Touch', 'Taken', null],
      ['2 Touch', 'Backtest', null],
      ['3 Touch', 'Backtest', null],
      ['V-Shape', 'Backtest', null],
    ]);
  });
  it('keeps only the backtests of the chosen projects', () => {
    const out = analysedTrades(all, { modes: ['backtest'], tests: ['t2', 't3'] }, tests);
    expect(out.map((x) => x.setup)).toEqual(['2 Touch', '3 Touch']);
  });
  it('keeps only the trades of the chosen Lab project, by its database', () => {
    const mixed = [...all, t('3 Touch', 'backtest', 'proj3'), t('Recap', 'backtest', 'recaps')];
    expect(analysedTrades(mixed, { modes: ['backtest'], tests: ['proj3'] }, tests).map((x) => x.setup)).toEqual(['3 Touch']);
  });
  it('reads the old single choice and falls back to taken', () => {
    expect(parseSelection('missed')).toEqual({ modes: ['missed'], tests: [] });
    expect(parseSelection('{"modes":["backtest","taken"],"tests":["t2"]}')).toEqual({ modes: ['taken', 'backtest'], tests: ['t2'] });
    expect(parseSelection('nonsense')).toEqual({ modes: ['taken'], tests: [] });
  });
});
