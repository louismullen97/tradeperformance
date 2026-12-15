import { describe, expect, it } from 'vitest';
import { hasTags, mainRuleCandidates, onPlan, planTagRefs, planOptions, feelingOptions, setupKey, strategySetups, strategyTrades, suggestedTags, tagResults, setupTags } from '../analytics/strategy';
import { TRADE_FIELDS } from '../fields/registry';
import { coerceValue } from '../validation/coerce';
import { backtestOnly, isTaken, takenOnly, tradeStatus } from '../trades/status';
import type { StandardTrade } from '../trades/types';

let n = 0;
const t = (date: string, r: number, setup: string, opt: Record<string, unknown> = {}): StandardTrade => ({
  id: `s${++n}`, trade_date: date, currency_pair: 'EURUSD', setup, risk_percentage: 0.25, result_r: r,
  profit_loss_percentage: r * 0.25, optional: opt as StandardTrade['optional'],
  source: { kind: 'notion', datasetId: 'ds', datasetName: 'J', recordId: `s${n}`, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
});

// 3 Touch: inline with trend wins, "Closed outside of structure" loses.
const live = [
  ...Array.from({ length: 6 }, (_, i) => t(`2026-0${(i % 6) + 1}-10`, 2, '3 touch', { technical_tags: ['Inline with HTF Trend'], behaviour_tags: ['Followed plan'] })),
  ...Array.from({ length: 4 }, (_, i) => t(`2026-0${i + 1}-20`, -1, '3 Touch', { technical_tags: ['Closed outside of structure'], behaviour_tags: ['FOMO entry'] })),
];
const backtests = [
  ...Array.from({ length: 6 }, (_, i) => t(`2027-01-0${i + 1}`, 1.5, '3 Touch', { trade_status: 'backtest', technical_tags: ['Inline with HTF Trend'] })),
  ...Array.from({ length: 4 }, (_, i) => t(`2027-02-0${i + 1}`, -1, '3 Touch', { trade_status: 'backtest', technical_tags: ['Closed outside of structure'], behaviour_tags: ['FOMO entry'] })),
];
const missed = [t('2026-05-05', 3, '3 Touch', { trade_status: 'missed', missed_reason: 'Hesitation' })];
const other = [t('2026-03-01', 1, 'V-Shapes'), t('2026-03-02', -1, 'V-Shape', { trade_status: 'backtest' }), t('2026-03-03', 1, '')];
const all = [...live, ...backtests, ...missed, ...other];

describe('trade status', () => {
  it('treats blank as taken and keeps backtests out of taken trades', () => {
    expect(tradeStatus(live[0])).toBe('taken');
    expect(tradeStatus(backtests[0])).toBe('backtest');
    expect(isTaken(backtests[0])).toBe(false);
    expect(takenOnly(all)).toHaveLength(live.length + 2);
    expect(backtestOnly(all)).toHaveLength(backtests.length + 1);
  });
  it('recognises Backtest in a Notion Trade Status column', () => {
    const field = TRADE_FIELDS.find((f) => f.key === 'trade_status')!;
    const res = coerceValue({ kind: 'select', name: 'Backtest' }, { id: 'p', name: 'Trade Status', type: 'select' } as never, field);
    expect(res).toMatchObject({ status: 'ok', value: 'backtest' });
  });
});

describe('strategy', () => {
  it('merges spellings of the same setup across journals', () => {
    expect(setupKey('3 touch')).toBe(setupKey('3 Touch'));
    expect(setupKey('V-Shapes')).toBe(setupKey('V-Shape'));
    expect(setupKey('Three touch')).toBe(setupKey('3-Touch'));
    expect(setupKey('Someone')).toBe('someone');
    const setups = strategySetups(all);
    const three = setups.find((s) => s.key === setupKey('3 Touch'))!;
    expect(three.label).toBe('3 Touch');
    expect(three.counts).toEqual({ taken: 10, missed: 1, backtest: 10 });
    expect(setups[0].key).toBe(three.key);
    expect(setups.find((s) => s.key === setupKey('V-Shape'))?.total).toBe(2);
    expect(setups.some((s) => s.key === '')).toBe(false);
  });

  it('filters by source and year, and reports each source apart', () => {
    const key = setupKey('3 Touch');
    expect(strategyTrades(all, { setup: key, statuses: ['taken'], year: null })).toHaveLength(10);
    expect(strategyTrades(all, { setup: key, statuses: ['taken', 'missed', 'backtest'], year: '2027' })).toHaveLength(10);
  });

  it('ranks tags by expectancy, leaves psychology out, and narrows by chosen tags', () => {
    const trades = strategyTrades(all, { setup: setupKey('3 Touch'), statuses: ['taken', 'backtest'], year: null });
    const withMood = [...trades, ...Array.from({ length: 3 }, () => t('2026-06-01', 1, '3 Touch', { psychology_tags: ['Calm'] }))];
    const rows = tagResults(withMood);
    expect(rows[0]).toMatchObject({ tag: 'Inline with HTF Trend', groupKey: 'pre_positive', lowSample: false });
    expect(rows[0].stats.count).toBe(12);
    expect(rows.at(-1)!.stats.avgR).toBe(-1);
    // Psychology (and Behaviour, which is psychology now) says nothing about the setup.
    expect(rows.some((r) => ['pre_psychology', 'post_psychology'].includes(r.groupKey))).toBe(false);
    // A focus area saved under the old Technical group still finds its trades.
    const chosen = [{ groupKey: 'technical', tag: 'Closed outside of structure' }];
    expect(trades.filter((x) => hasTags(x, chosen))).toHaveLength(8);
    expect(tagResults(trades.filter((x) => hasTags(x, chosen))).map((r) => r.tag)).toEqual(expect.arrayContaining(['Closed outside of structure']));
  });

});

describe('trading plan', () => {
  const touch = strategyTrades(all, { setup: '3 touch', statuses: ['taken', 'missed', 'backtest'], year: null });
  it('suggests tags with 10+ trades that pay, and resolves saved names to their group', () => {
    expect(suggestedTags(touch).map((r) => r.tag)).toEqual(['Inline with HTF Trend']);
    const refs = planTagRefs(touch, ['Inline with HTF Trend', 'Followed plan', 'Gone']);
    // Plans hold technicals; a psychology tag saved before the restructure is left out.
    expect(refs.map((r) => r.groupKey)).toEqual(['pre_positive']);
    expect(touch.filter((x) => onPlan(x, refs))).toHaveLength(12);
    expect(onPlan(touch[0], refs.slice(0, 1))).toBe(true);
  });
  it('needs every main rule to be on plan, and spots a tag on most wins in every setup', () => {
    const refs = planTagRefs(touch, ['Inline with HTF Trend']);
    const win = t('2026-07-01', 2, '3 Touch', { pre_positive_tags: ['Inline with HTF Trend'] });
    const ruled = t('2026-07-02', 2, '3 Touch', { pre_positive_tags: ['Inline with HTF Trend', 'Positioning'] });
    const main = [{ groupKey: 'pre_positive', tag: 'Positioning' }];
    expect(onPlan(win, refs)).toBe(true);
    expect(onPlan(win, refs, main)).toBe(false);
    expect(onPlan(ruled, refs, main)).toBe(true);
    const wins = (setup: string, extra: string) => Array.from({ length: 4 }, (_, i) => t(`2026-08-0${i + 1}`, 1, setup, { pre_positive_tags: i < 3 ? ['Positioning', extra] : ['Positioning'] }));
    const two = [...wins('3 Touch', 'Inline with HTF Trend'), ...wins('V-Shape', 'Clean break')];
    expect(mainRuleCandidates(two)).toEqual(['Positioning']);
    expect(mainRuleCandidates(wins('3 Touch', 'Inline with HTF Trend'))).toEqual([]);
  });
  it('reads a ticked Trading plan checkbox as Yes', () => {
    const field = TRADE_FIELDS.find((f) => f.key === 'trading_plan')!;
    expect(coerceValue({ kind: 'checkbox', checked: true }, { id: 'p', name: 'Trading plan', type: 'checkbox' } as never, field)).toMatchObject({ value: 'Yes' });
    expect(coerceValue({ kind: 'checkbox', checked: false }, { id: 'p', name: 'Trading plan', type: 'checkbox' } as never, field).status).toBe('empty');
  });
});

describe('feelings in the trading plan', () => {
  const f = (pre_positive_tags: string[], pre_psychology_tags: string[]) =>
    ({ id: Math.random().toString(36), trade_date: '2026-09-01', setup: '3 Touch', result_r: 1, optional: { pre_positive_tags, pre_psychology_tags } }) as unknown as StandardTrade;
  const trades = Array.from({ length: 4 }, () => f(['Positioning', 'Patient'], ['Felt calm', 'FOMO']));
  it('keeps feelings out of setup points, even typed in a technical column', () => {
    expect(planOptions(trades).map((r) => r.tag)).toEqual(['Positioning']);
  });
  it('offers good feelings for main rules and counts them', () => {
    expect(feelingOptions(trades).map((r) => r.tag).sort()).toEqual(['Felt calm', 'Patient']);
    expect(planTagRefs(trades, ['Felt calm'], true)).toHaveLength(1);
    expect(planTagRefs(trades, ['Felt calm'])).toHaveLength(0);
  });
});

describe('tags offered for a setup', () => {
  const t = (setup: string, tags: string[]) => ({ setup, optional: { technical_tags: tags } }) as unknown as StandardTrade;
  const trades = [t('3 Touch', ['Clean', 'HTF']), t('3 touch', ['Clean']), t('Insurance', ['Hedge'])];
  it('puts the tags used with the setup first, most used first, then its plan tags', () => {
    expect(setupTags(trades, 'technical_tags', '3 Touch', ['Levels', 'HTF'])).toEqual([{ tag: 'Clean', count: 2 }, { tag: 'HTF', count: 1 }, { tag: 'Levels', count: 0 }]);
  });
  it('gives null for a setup with no history or plan tags, so every tag shows', () => {
    expect(setupTags(trades, 'technical_tags', 'Breakout')).toBeNull();
    expect(setupTags(trades, 'technical_tags', '')).toBeNull();
  });
});
