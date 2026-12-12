import { describe, expect, it } from 'vitest';
import { detectRoles } from '../centre/detect';
import { PLAYBOOK_FIELDS } from '../centre/playbook';
import { ACCOUNT_FIELDS } from '../accounts/accounts';
import { TRADE_FIELDS } from '../fields/registry';
import { FLOW_FIELDS } from '../flow/flow';
import { MOMENT_FIELDS } from '../moments/moments';
import { LESSON_FIELDS } from '../lessons/lessons';
import { TEST_FIELDS } from '../tests/tests';
import { DAILY_FIELDS, PLAN_FIELDS } from '../review/daily';
import type { SourceProperty } from '../source/types';
import { schemaFingerprint } from '../source/types';

type T = SourceProperty['type'];
const db = (name: string, props: [string, T][]) => {
  const properties = props.map(([n, type], i): SourceProperty => ({ id: `${name}-${i}`, name: n, type, nativeType: type }));
  return { dataset: { id: name, kind: 'notion' as const, name, recordCount: 0 }, schema: { datasetId: name, properties, fingerprint: schemaFingerprint(properties) } };
};

const FIELDS = { trades: TRADE_FIELDS, daily: DAILY_FIELDS, flow: FLOW_FIELDS, plans: PLAN_FIELDS, playbook: PLAYBOOK_FIELDS, accounts: ACCOUNT_FIELDS, moments: MOMENT_FIELDS, lessons: LESSON_FIELDS, tests: TEST_FIELDS };

describe('Trading Centre detection', () => {
  const inputs = [
    db('2027 Trade Journal', [['Name', 'title'], ['Date', 'date'], ['Pair', 'select'], ['Setup', 'select'], ['Risk %', 'number'], ['R', 'number'], ['P/L %', 'number'], ['PnL', 'number'], ['Direction', 'select'], ['Timeframe', 'select'], ['Session', 'select'], ['Positive tags', 'multi_select'], ['Negative tags', 'multi_select'], ['Psychology', 'multi_select'], ['Status', 'select']]),
    db('Daily ASR', [['Name', 'title'], ['Date', 'date'], ['Performance', 'number'], ['Flow', 'number'], ['Wins', 'multi_select'], ['Mistakes', 'multi_select'], ['Emotions', 'multi_select'], ['Observations', 'text'], ['Decisions', 'text'], ['Lesson', 'text']]),
    db('Flow Log', [['Name', 'title'], ['Date', 'date'], ['Time of Day', 'select'], ['Flow', 'number'], ['Positive Flow', 'multi_select'], ['Negative Flow', 'multi_select'], ['Notes', 'text']]),
    db('Plans', [['Name', 'title'], ['Type', 'select'], ['Period', 'date'], ['Status', 'select'], ['Notes', 'text']]),
    db('Playbook', [['Setup', 'title'], ['Strategy', 'select'], ['Status', 'select'], ['Timeframes', 'multi_select'], ['Sessions', 'multi_select'], ['Entry rules', 'text'], ['Invalidation', 'text'], ['Screenshots', 'files']]),
    db('Reviews', [['Name', 'title'], ['Period', 'select'], ['Date', 'date'], ['Net R', 'number'], ['Win rate', 'number'], ['Trades', 'number'], ['P/L %', 'number']]),
    db('Accounts', [['Account', 'title'], ['Type', 'select'], ['Starting balance', 'number'], ['Profit target', 'number'], ['Max drawdown', 'number'], ['Daily loss limit', 'number'], ['Drawdown type', 'select'], ['Status', 'select'], ['Start date', 'date']]),
    db('Daily Log', [['Name', 'title'], ['Logged', 'date'], ['Type', 'select'], ['Pair', 'select'], ['Setup', 'select'], ['Emotions', 'multi_select'], ['Thoughts & Feelings', 'text'], ['Outcome', 'select'], ['Outcome R', 'number']]),
    db('Lessons', [['Name', 'title'], ['Stage', 'select'], ['Setup', 'select'], ['Rule', 'text'], ['Source', 'text'], ['Link', 'url'], ['Notes', 'text']]),
    db('Tests', [['Name', 'title'], ['Filter', 'text'], ['Goal', 'number'], ['Target R', 'number'], ['Verdict', 'select'], ['Notes', 'text']]),
    db('Backtests', [['Name', 'title'], ['Date', 'date'], ['Pair', 'select'], ['Setup', 'select'], ['Risk %', 'number'], ['R', 'number'], ['P/L %', 'number']]),
    db('Missed Trades', [['Name', 'title'], ['Date', 'date'], ['Pairs', 'select'], ['Direction', 'select'], ['PNL(potential)', 'number'], ['Session', 'select'], ['Positive tags', 'multi_select'], ['Rating(1-5)', 'number']]),
  ];
  const result = detectRoles(inputs, FIELDS);
  it('assigns every Trading Centre database its role', () => {
    expect(Object.fromEntries(result.map((d) => [d.dataset.name, d.role]))).toEqual({
      '2027 Trade Journal': 'trades',
      'Daily ASR': 'daily',
      'Flow Log': 'flow',
      Plans: 'plans',
      Playbook: 'playbook',
      Reviews: 'reviews',
      Accounts: 'accounts',
      'Daily Log': 'moments',
      Lessons: 'lessons',
      Tests: 'tests',
      Backtests: 'trades',
      'Missed Trades': null,
    });
  });
  it('returns ready-to-use mappings', () => {
    const daily = result.find((d) => d.role === 'daily')!;
    expect(daily.candidate?.ready).toBe(true);
    expect(daily.candidate?.config?.source.target).toBe('daily');
  });
});

import { applyPlaybook, LocalStoragePlaybookRepository, type PlaybookEntry } from '../centre/playbook';
import { createPlanTarget, createPlaybookTarget } from '../import/targets';
import { LocalStoragePlanRepository } from '../review/daily';
import { createSuggestedConfig } from '../mapping/config';
import { validateRecords } from '../validation/validate';
import type { StandardTrade } from '../trades/types';
import { getDimension } from '../analytics/dimensions';
import { planProperties } from '../../../server/notion/plans';
import type { NotionDataSource } from '../../sources/notion/types';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as Storage;
};

describe('Accounts with a plain "Name" title', () => {
  it('is still found by its name, with the title as the account name', () => {
    const [acc, fc] = detectRoles([db('Prop Firm Accounts', [['Name', 'title'], ['Tags', 'multi_select']]), db('Daily Forecast', [['Name', 'title'], ['Date', 'date']])], FIELDS);
    expect(acc.role).toBe('accounts');
    expect(acc.candidate?.config?.entries.account_name.propertyId).toBe('Prop Firm Accounts-0');
    expect(fc.role).not.toBe('accounts');
  });
});

describe('A calendar with Date and Type', () => {
  it('is not taken for Moments; a "Daily Log" is', () => {
    const cols: [string, T][] = [['Name', 'title'], ['Date', 'date'], ['Type', 'select']];
    const [cal, log] = detectRoles([db('Master Calendar', cols), db('Daily Log', cols)], FIELDS);
    expect(cal.role).not.toBe('moments');
    expect(log.role).toBe('moments');
  });
});

describe('Playbook strategies', () => {
  const trade = (setup: string, strategy?: string): StandardTrade => ({
    id: setup, trade_date: '2026-11-02', currency_pair: 'EURUSD', setup, risk_percentage: 0.25, result_r: 1, profit_loss_percentage: 0.25,
    optional: strategy ? { strategy } : {},
    source: { kind: 'notion', datasetId: 'd', datasetName: 'J', recordId: setup, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
  });
  const entry = (setup: string, strategy: string): PlaybookEntry => ({ id: setup, setup, strategy, status: 'Active', timeframes: [], sessions: [], planTags: [], entryRules: null, invalidation: null, source: { kind: 'notion', datasetId: 'p', datasetName: 'Playbook', recordId: setup } });
  it('fills strategy from the playbook by setup name, keeping any the journal recorded', () => {
    const out = applyPlaybook([trade('3 Touch'), trade('FVG', 'ICT'), trade('Unknown')], [entry('3 touch', 'Falcon'), entry('FVG', 'Falcon')]);
    expect(out.map((t) => getDimension('strategy').values(t))).toEqual([['Falcon'], ['ICT'], []]);
  });
});

describe('Playbook sync', () => {
  it('keeps trading plan rows that have no strategy', async () => {
    const props = db('Playbook', [['Setup', 'title'], ['Strategy', 'select'], ['Plan tags', 'multi_select']]);
    const repo = new LocalStoragePlaybookRepository(memory());
    const target = createPlaybookTarget(repo);
    const config = createSuggestedConfig(props.dataset, props.schema, target.fields, 'playbook');
    const [setup, , tags] = props.schema.properties.map((p) => p.id);
    const rec = { id: 'a', url: 'https://notion.so/a', values: { [setup]: { kind: 'text' as const, text: '2 Touch' }, [tags]: { kind: 'multi_select' as const, names: ['Inline with HTF Trend', 'Positioning'] } } };
    await target.commit(validateRecords([rec], props.schema.properties, config, target.fields), {}, props.dataset, config);
    expect((await repo.list()).map((e) => [e.setup, e.planTags])).toEqual([['2 Touch', ['Inline with HTF Trend', 'Positioning']]]);
  });
});

describe('Plans', () => {
  const props = [db('Plans', [['Name', 'title'], ['Type', 'select'], ['Period', 'date'], ['Status', 'select']])][0];
  it('imports items into the right review period with their status', async () => {
    const repo = new LocalStoragePlanRepository(memory());
    const target = createPlanTarget(repo);
    const config = createSuggestedConfig(props.dataset, props.schema, target.fields, 'plans');
    const [title, type, period, status] = props.schema.properties.map((p) => p.id);
    const rec = (id: string, name: string, kind: string, date: string, st: string) => ({
      id, url: `https://notion.so/${id}`,
      values: { [title]: { kind: 'text' as const, text: name }, [type]: { kind: 'select' as const, name: kind }, [period]: { kind: 'date' as const, start: date, end: null }, [status]: { kind: 'select' as const, name: st } },
    });
    const report = validateRecords([rec('a', 'Max 2 trades a day', 'Commitment', '2026-11-25', 'Kept'), rec('b', 'Pass the funded challenge', 'Objective', '2026-11-10', 'Open')], props.schema.properties, config, target.fields);
    const result = await target.commit(report, {}, props.dataset, config);
    expect(result.imported).toBe(2);
    expect(repo.get('week:2026-11-23')).toEqual([{ id: 'n_a', text: 'Max 2 trades a day', status: 'kept', notion: { pageId: 'a', url: 'https://notion.so/a' } }]);
    expect(repo.get('quarter:2026-10-01').map((i) => i.text)).toEqual(['Pass the funded challenge']);
    // Re-importing after the item moved week replaces it rather than duplicating.
    await target.commit(validateRecords([rec('a', 'Max 2 trades a day', 'Commitment', '2026-12-01', 'Open')], props.schema.properties, config, target.fields), {}, props.dataset, config);
    expect(repo.get('week:2026-11-23')).toEqual([]);
    expect(repo.get('week:2026-11-30')[0].status).toBe('open');
  });
  it('writes plan items back with type, period and status', () => {
    const ds = { object: 'data_source', id: 'p', title: [], last_edited_time: '', properties: {
      Name: { id: 't', name: 'Name', type: 'title', title: {} }, Type: { id: 'k', name: 'Type', type: 'select', select: { options: [] } },
      Period: { id: 'd', name: 'Period', type: 'date', date: {} }, Status: { id: 's', name: 'Status', type: 'select', select: { options: [] } },
    } } as unknown as NotionDataSource;
    expect(planProperties(ds, { dataSourceId: 'p', item: { id: 'x', text: 'Journal daily', status: 'missed' }, period: 'month', start: '2026-11-01', end: '2026-11-30' })).toEqual({
      Name: { title: [{ type: 'text', text: { content: 'Journal daily' } }] },
      Type: { select: { name: 'Focus area' } },
      Period: { date: { start: '2026-11-01', end: '2026-11-30' } },
      Status: { select: { name: 'Missed' } },
    });
  });
});

import { carryForward } from '../review/daily';

describe('Weekly objectives', () => {
  it('carries an objective into next week once, keeping its description and area', () => {
    const items = [{ id: 'a', text: 'Hold to target', status: 'open' as const, notes: 'No early exits', area: 'Early exit', evidence: 'Cut 2 of 5', notion: { pageId: 'x' } }];
    const r = carryForward(items, [], 'a');
    expect(r.items[0].status).toBe('carried');
    expect(r.next).toEqual([{ id: expect.any(String), text: 'Hold to target', status: 'open', notes: 'No early exits', area: 'Early exit' }]);
    expect(carryForward(r.items, r.next, 'a').next).toHaveLength(1);
  });
  it('writes the objective fields and Carried forward status to Notion', () => {
    const ds = { object: 'data_source', id: 'p', title: [], last_edited_time: '', properties: {
      Name: { id: 't', name: 'Name', type: 'title', title: {} }, Status: { id: 's', name: 'Status', type: 'select', select: { options: [] } },
      Notes: { id: 'n', name: 'Notes', type: 'rich_text', rich_text: {} }, Evidence: { id: 'e', name: 'Evidence', type: 'rich_text', rich_text: {} },
      Improved: { id: 'i', name: 'Improved', type: 'select', select: { options: [] } },
    } } as unknown as NotionDataSource;
    const out = planProperties(ds, { dataSourceId: 'p', item: { id: 'x', text: 'Hold', status: 'carried', notes: 'No early exits', evidence: 'Cut 2 of 5', improved: 'partly' }, period: 'week', start: '2026-12-07', end: '2026-12-13' });
    expect(out.Status).toEqual({ select: { name: 'Carried forward' } });
    expect(out.Notes).toEqual({ rich_text: [{ type: 'text', text: { content: 'No early exits' } }] });
    expect(out.Evidence).toEqual({ rich_text: [{ type: 'text', text: { content: 'Cut 2 of 5' } }] });
    expect(out.Improved).toEqual({ select: { name: 'Partly' } });
  });
});

import { monthByMonth } from '../review/centre';
import { periodRange as monthRange } from '../analytics/review';

describe('Month by month', () => {
  const t = (id: string, date: string, r: number): StandardTrade => ({
    id, trade_date: date, currency_pair: 'EURUSD', setup: 'A', risk_percentage: 0.5, result_r: r, profit_loss_percentage: r * 0.5, optional: {},
    source: { kind: 'notion', datasetId: 'd', datasetName: 'J', recordId: id, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
  });
  it('lists months from the first with data, with stats and assessed weekly objectives', () => {
    const trades = [t('a', '2026-10-06', 2), t('b', '2026-10-07', -1), t('c', '2026-12-02', 1)];
    const plans = [
      { key: 'week:2026-10-05', item: { id: '1', text: 'x', status: 'kept' as const } },
      { key: 'week:2026-10-05', item: { id: '2', text: 'y', status: 'carried' as const } },
      { key: 'week:2026-10-12', item: { id: '3', text: 'z', status: 'open' as const } },
      { key: 'month:2026-10-01', item: { id: '4', text: 'focus', status: 'kept' as const } },
    ];
    const out = monthByMonth(monthRange('month', '2026-12-08'), trades, [], [], plans, '2026-12-08');
    expect(out.map((p) => p.range.start)).toEqual(['2026-10-01', '2026-11-01', '2026-12-01']);
    expect(out[0].perf.netR).toBe(1);
    expect(out[0].objectives).toEqual({ kept: 1, total: 2 });
    expect(out[1].perf.count).toBe(0);
  });
});
