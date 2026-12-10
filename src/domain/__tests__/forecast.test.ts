import { describe, expect, it } from 'vitest';
import { forecastWeek, pairOutcome, parseForecastDay, parseForecastLines, parsePairHeader } from '../forecast/forecast';
import type { Moment } from '../moments/moments';
import type { StandardTrade } from '../trades/types';

const t = (date: string, pair: string, setup: string, r: number, status?: string) =>
  ({ id: `${date}${pair}${setup}${r}`, trade_date: date, currency_pair: pair, setup, result_r: r, risk_percentage: 0.5, profit_loss_percentage: r / 2, optional: status ? { trade_status: status } : {}, source: { recordId: 'x' } }) as unknown as StandardTrade;

describe('forecast pages', () => {
  it('reads pair headings in Tradelens and hand-written styles', () => {
    expect(parsePairHeader('Pair #1) EURJPY – Short')).toEqual({ pair: 'EURJPY', bias: 'Short' });
    expect(parsePairHeader('EUR JPY - Short')).toEqual({ pair: 'EURJPY', bias: 'Short' });
    expect(parsePairHeader('GBP CAD - Neutral')).toEqual({ pair: 'GBPCAD', bias: 'Neutral' });
    expect(parsePairHeader('Pair #2) ')).toBeNull();
    expect(parsePairHeader('Weekly')).toBeNull();
    expect(parsePairHeader('IF price drops out with strong H1 momentum')).toBeNull();
  });
  it('collects setups, plan and chart count under each pair', () => {
    const pairs = parseForecastLines(['Table of Contents', 'Pair #1) EURJPY – Short', 'Setups: 2 Touch, V-Shape', 'My Forecasts (Screenshots)', '[image]', '[image]', 'IF price drops out → take the RRE.', 'GBP CAD - Neutral', 'Wait for the H1 break.']);
    expect(pairs).toEqual([
      { pair: 'EURJPY', bias: 'Short', setups: ['2 Touch', 'V-Shape'], plan: 'IF price drops out → take the RRE.', charts: 2 },
      { pair: 'GBPCAD', bias: 'Neutral', setups: [], plan: 'Wait for the H1 break.', charts: 0 },
    ]);
  });

  it('reads the day notes back, from every day heading', () => {
    const lines = ['The day', 'CPI at 13:30.', '[image]', 'Pair #1) EURJPY – Short', 'Wait.', 'The day', 'Two trades max.'];
    expect(parseForecastDay(lines)).toEqual({ notes: 'CPI at 13:30.\nTwo trades max.', charts: 1 });
    expect(parseForecastDay(['Pair #1) EURJPY – Short', 'Wait.'])).toBeUndefined();
  });

  it('keeps chart links and notes with their section', () => {
    const lines = ['The day', '[image] https://n/a.png\tCPI spike', 'Pair #1) EURJPY – Short', '[image] https://n/b.png\t', 'Wait.'];
    expect(parseForecastDay(lines)?.images).toEqual([{ url: 'https://n/a.png', name: 'CPI spike' }]);
    expect(parseForecastLines(lines)[0]).toMatchObject({ charts: 1, images: [{ url: 'https://n/b.png' }], plan: 'Wait.' });
  });

  it("keeps the day's notes out of the pairs, even when added after one", () => {
    const pairs = parseForecastLines(['Pair #1) EURJPY – Short', 'Wait for the H1 break.', 'The day', 'CPI at 13:30.', '[image]', 'Pair #2) GBPCAD – Long', 'Above 1.74.']);
    expect(pairs.map((p) => [p.pair, p.plan, p.charts])).toEqual([['EURJPY', 'Wait for the H1 break.', 0], ['GBPCAD', 'Above 1.74.', 0]]);
  });
});

describe('forecast against what you did', () => {
  const trades = [t('2026-12-09', 'GBPUSD', '2 Touch', 2.1), t('2026-12-09', 'XAUUSD', '3 Touch', 3, 'missed'), t('2026-12-09', 'EURJPY', 'Insurance Entry', -1), t('2026-12-09', 'GBPUSD', 'V-Shape', 1)];
  const moments = [{ type: 'Avoided', loggedAt: '2026-12-09T13:25:00Z', pair: 'EURUSD', setup: 'V-Shape' }] as unknown as Moment[];
  const fc = [{ id: 'f', date: '2026-12-09', pairs: [
    { pair: 'GBPUSD', bias: 'Short' as const, setups: ['2 Touch'], plan: '' },
    { pair: 'EURUSD', bias: 'Neutral' as const, setups: ['V-Shape'], plan: '' },
    { pair: 'XAUUSD', bias: 'Long' as const, setups: ['3 Touch', 'Liquidity sweep'], plan: '' },
    { pair: 'AUDUSD', bias: null, setups: [], plan: '' },
  ] }];
  it('matches on pair and setup', () => {
    const [g, e, x, a] = fc[0].pairs;
    expect(pairOutcome(g, '2026-12-09', trades, moments)).toEqual({ kind: 'taken', r: 2.1 });
    expect(pairOutcome(e, '2026-12-09', trades, moments)).toEqual({ kind: 'avoided' });
    expect(pairOutcome(x, '2026-12-09', trades, moments)).toEqual({ kind: 'missed', r: 3 });
    expect(pairOutcome(a, '2026-12-09', trades, moments)).toEqual({ kind: 'none' });
  });
  it('sums the week by setup and flags trades outside the forecast', () => {
    const w = forecastWeek(fc, trades, moments);
    expect(w).toMatchObject({ days: 1, forecast: 4, taken: { count: 1, r: 2.1 }, missed: { count: 1, r: 3 }, avoided: 1 });
    expect(w.bySetup.find((r) => r.setup === '3 Touch')).toEqual({ setup: '3 Touch', forecast: 1, taken: 0, missed: 1, avoided: 0 });
    expect(w.unplanned.map((x) => `${x.currency_pair} ${x.setup}`)).toEqual(['EURJPY Insurance Entry', 'GBPUSD V-Shape']);
    expect(w.inside.map((x) => `${x.currency_pair} ${x.setup}`)).toEqual(['GBPUSD 2 Touch']);
  });
});
