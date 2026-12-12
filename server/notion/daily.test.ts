import { describe, expect, it } from 'vitest';
import { emptyDaily } from '../../src/domain/review/daily';
import type { NotionDataSource } from '../../src/sources/notion/types';
import { NotionClient } from './client';
import { dailyProperties, upsertDailyPage } from './daily';

const ds = {
  object: 'data_source',
  id: 'ds-1',
  title: [],
  last_edited_time: '',
  properties: {
    Name: { id: 't', name: 'Name', type: 'title', title: {} },
    Date: { id: 'd', name: 'Date', type: 'date', date: {} },
    Performance: { id: 'p', name: 'Performance', type: 'number', number: { format: 'number' } },
    Flow: { id: 'f', name: 'Flow', type: 'number', number: { format: 'number' } },
    Wins: { id: 'w', name: 'Wins', type: 'multi_select', multi_select: { options: [] } },
    Mistakes: { id: 'm', name: 'Mistakes', type: 'multi_select', multi_select: { options: [] } },
    Emotions: { id: 'e', name: 'Emotions', type: 'multi_select', multi_select: { options: [] } },
    Lesson: { id: 'l', name: 'Lesson', type: 'rich_text', rich_text: {} },
  },
} as unknown as NotionDataSource;

const entry = { ...emptyDaily('2026-11-24'), performanceScore: 8, flowScore: 7, wins: ['Avoided a poor trade'], mistakes: ['Overtraded, twice'], lesson: 'Wait for the close' };

describe('daily sync', () => {
  it('maps a daily review onto matching properties', () => {
    expect(dailyProperties(ds, entry)).toEqual({
      Name: { title: [{ type: 'text', text: { content: 'Tue 24 Nov 2026' } }] },
      Date: { date: { start: '2026-11-24' } },
      Performance: { number: 8 },
      Flow: { number: 7 },
      Wins: { multi_select: [{ name: 'Avoided a poor trade' }] },
      Mistakes: { multi_select: [{ name: 'Overtraded  twice' }] },
      Emotions: { multi_select: [] },
      Lesson: { rich_text: [{ type: 'text', text: { content: 'Wait for the close' } }] },
    });
  });

  const run = async (existing: boolean) => {
    const calls: string[] = [];
    const impl = (async (input: URL, init: RequestInit) => {
      const path = new URL(input).pathname.replace('/v1', '');
      calls.push(`${init.method} ${path}`);
      const json = path.startsWith('/data_sources/') && !path.endsWith('/query') ? ds : path.endsWith('/query') ? { results: existing ? [{ id: 'pg', url: 'u' }] : [] } : { id: 'pg', url: 'u' };
      return new Response(JSON.stringify(json));
    }) as unknown as typeof fetch;
    const client = new NotionClient({ token: 's', fetchImpl: impl, minIntervalMs: 0, sleep: async () => {} });
    const res = await upsertDailyPage(client, { dataSourceId: 'ds-1', entry });
    return { calls, res };
  };
  it('creates the page when the day has none', async () => {
    const { calls, res } = await run(false);
    expect(calls).toEqual(['GET /data_sources/ds-1', 'POST /data_sources/ds-1/query', 'POST /pages']);
    expect(res.created).toBe(true);
  });
  it("updates the day's existing page instead of duplicating it", async () => {
    const { calls, res } = await run(true);
    expect(calls.at(-1)).toBe('PATCH /pages/pg');
    expect(res.created).toBe(false);
  });
});

import { ratingGaps } from '../../src/domain/review/rating';
import { updateTradePage } from './trade';
import { NotionApiError } from './client';
import { planProperties } from './plans';
import type { StandardTrade } from '../../src/domain/trades/types';

describe('review rating', () => {
  const tr = (id: string, orig: number, review: number | null, behaviour: string[] = []): StandardTrade => ({
    id, trade_date: '2026-11-24', currency_pair: 'EURUSD', setup: '3 Touch', risk_percentage: 0.25, result_r: 1, profit_loss_percentage: 0.25,
    optional: { execution_rating: orig, review_rating: review, behaviour_tags: behaviour },
    source: { kind: 'notion', datasetId: 'd', datasetName: 'J', recordId: id, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
  });
  it('finds trades rated more generously at the time', () => {
    const g = ratingGaps([tr('a', 5, 2, ['FOMO entry']), tr('b', 4, 2, ['FOMO entry']), tr('c', 3, 3), tr('d', 2, 4), tr('e', 4, null)]);
    expect(g).toMatchObject({ compared: 4, rated: 5, avgOriginal: 3.5, avgReview: 2.8, lowSample: true });
    expect(g.overrated.map((t) => t.id)).toEqual(['a', 'b']);
    expect(g.underrated.map((t) => t.id)).toEqual(['d']);
    expect(g.overratedTags[0]).toEqual({ group: 'Post-trade psychology', tag: 'FOMO entry', count: 2 });
  });
  const fakeNotion = (lastEdited = '2026-12-01T10:00:00.000Z') => {
    const calls: { method: string; path: string; body: unknown }[] = [];
    const impl = (async (input: URL, init: RequestInit) => {
      const path = new URL(input).pathname.replace('/v1', '');
      calls.push({ method: init.method ?? 'GET', path, body: init.body ? JSON.parse(init.body as string) : undefined });
      const json = path.startsWith('/data_sources/')
        ? { id: 'ds', properties: {
            Review: { id: 'v', name: 'Review rating (1-5)', type: 'number', number: {} },
            Behaviour: { id: 'b', name: 'Behaviour', type: 'multi_select', multi_select: { options: [] } },
            Lesson: { id: 'l', name: 'Lesson', type: 'rich_text', rich_text: {} },
            Status: { id: 's', name: 'Review Status', type: 'select', select: { options: [] } },
          } }
        : { id: 'pg', url: 'u', last_edited_time: lastEdited };
      return new Response(JSON.stringify(json));
    }) as unknown as typeof fetch;
    return { calls, client: new NotionClient({ token: 's', fetchImpl: impl, minIntervalMs: 0, sleep: async () => {} }) };
  };
  it('writes trade edits to the columns by property id', async () => {
    const { calls, client } = fakeNotion();
    const res = await updateTradePage(client, { dataSourceId: 'ds', pageId: 'pg', values: { v: 3, b: ['Patient', 'Early, exit'], l: 'Wait for the close', s: 'Reviewed' } });
    expect(res.lastEditedTime).toBe('2026-12-01T10:00:00.000Z');
    expect(calls.at(-1)).toEqual({ method: 'PATCH', path: '/pages/pg', body: { properties: {
      'Review rating (1-5)': { number: 3 },
      Behaviour: { multi_select: [{ name: 'Patient' }, { name: 'Early  exit' }] },
      Lesson: { rich_text: [{ type: 'text', text: { content: 'Wait for the close' } }] },
      'Review Status': { select: { name: 'Reviewed' } },
    } } });
  });
  it('refuses to overwrite a trade changed in Notion since the last sync', async () => {
    const { calls, client } = fakeNotion('2026-12-01T11:00:00.000Z');
    await expect(updateTradePage(client, { dataSourceId: 'ds', pageId: 'pg', values: { v: 3 }, expectedLastEdited: '2026-12-01T10:00:00.000Z' })).rejects.toBeInstanceOf(NotionApiError);
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });
  it('logs a new trade into the journal when there is no page yet', async () => {
    const { calls, client } = fakeNotion();
    const res = await updateTradePage(client, { dataSourceId: 'ds', values: { v: 4, b: [] } });
    expect(res.id).toBe('pg');
    expect(calls.at(-1)).toEqual({ method: 'POST', path: '/pages', body: { parent: { type: 'data_source_id', data_source_id: 'ds' }, properties: {
      'Review rating (1-5)': { number: 4 },
      Behaviour: { multi_select: [] },
    } } });
  });
  it('syncs focus area source and goal to Plans', () => {
    const plansDs = { object: 'data_source', id: 'p', title: [], last_edited_time: '', properties: {
      Name: { id: 't', name: 'Name', type: 'title', title: {} }, Source: { id: 's', name: 'Source', type: 'rich_text', rich_text: {} }, Goal: { id: 'g', name: 'Goal', type: 'select', select: { options: [] } },
    } } as unknown as NotionDataSource;
    const props = planProperties(plansDs, { dataSourceId: 'p', item: { id: 'x', text: 'Revenge trading', status: 'open', source: 'behaviour=Revenge trading', goal: 'fewer' }, period: 'month', start: '2026-11-27', end: '2026-11-30' });
    expect(props.Source).toEqual({ rich_text: [{ type: 'text', text: { content: 'behaviour=Revenge trading' } }] });
    expect(props.Goal).toEqual({ select: { name: 'Fewer occurrences' } });
  });
});

describe('screenshots on a new page', () => {
  it('uploads each image and adds it to the page body', async () => {
    const calls: string[] = [];
    let children: unknown;
    const impl = (async (input: URL, init: RequestInit) => {
      const path = new URL(input).pathname.replace('/v1', '');
      calls.push(`${init.method} ${path}`);
      if (path.endsWith('/children')) children = JSON.parse(String(init.body)).children;
      const json = path.startsWith('/data_sources/') ? ds : path === '/file_uploads' ? { id: 'up1' } : { id: 'pg', url: 'u', last_edited_time: '' };
      return new Response(JSON.stringify(json));
    }) as unknown as typeof fetch;
    const client = new NotionClient({ token: 's', fetchImpl: impl, minIntervalMs: 0, sleep: async () => {} });
    await updateTradePage(client, { dataSourceId: 'ds-1', values: { t: 'Avoided · USDJPY' }, notes: 'Waited for the retest.', images: [{ filename: 'a.png', contentType: 'image/png', base64: btoa('png-bytes') }, { filename: 'b.png', contentType: 'image/png', base64: btoa('png-bytes'), caption: ' Swept the low ' }] });
    expect(calls).toEqual(['GET /data_sources/ds-1', 'POST /pages', 'POST /file_uploads', 'POST /file_uploads/up1/send', 'POST /file_uploads', 'POST /file_uploads/up1/send', 'PATCH /blocks/pg/children']);
    // A note under a photo becomes its caption; no note, no caption.
    expect(children).toEqual([
      { type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: 'Waited for the retest.' } }] } },
      { type: 'image', image: { type: 'file_upload', file_upload: { id: 'up1' } } },
      { type: 'image', image: { type: 'file_upload', file_upload: { id: 'up1' }, caption: [{ type: 'text', text: { content: 'Swept the low' } }] } },
    ]);
  });
});

describe('relation values', () => {
  it('writes page ids as a relation and skips anything else', async () => {
    const { toNotionValue } = await import('./trade');
    expect(toNotionValue('url', 'https://example.com/webinar')).toEqual({ url: 'https://example.com/webinar' });
    expect(toNotionValue('url', null)).toEqual({ url: null });
    expect(toNotionValue('relation', '2a1b3c4d-0000-1111-2222-333344445555')).toEqual({ relation: [{ id: '2a1b3c4d-0000-1111-2222-333344445555' }] });
    expect(toNotionValue('relation', 'aaaaaaaa-0000-1111-2222-333344445555,bbbbbbbb-0000-1111-2222-333344445555')).toEqual({ relation: [{ id: 'aaaaaaaa-0000-1111-2222-333344445555' }, { id: 'bbbbbbbb-0000-1111-2222-333344445555' }] });
    expect(toNotionValue('relation', null)).toEqual({ relation: [] });
    expect(toNotionValue('relation', 'not an id')).toEqual({ relation: [] });
  });
});

describe('ensureTradeRelation', () => {
  const run = async (props: Record<string, unknown>) => {
    const calls: { method: string; body: unknown }[] = [];
    const impl = (async (_input: URL, init: RequestInit) => {
      calls.push({ method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body as string) : undefined });
      const json = init.method === 'PATCH' ? { properties: { Trade: { id: 'new', name: 'Trade', type: 'relation' } } } : { id: 'ds', properties: props };
      return new Response(JSON.stringify(json), { status: 200 });
    }) as typeof fetch;
    const { ensureTradeRelation } = await import('./trade');
    const res = await ensureTradeRelation(new NotionClient({ token: 's', fetchImpl: impl, minIntervalMs: 0, sleep: async () => {} }), 'ds', 'trades-ds');
    return { res, calls };
  };
  it('reuses an existing Trade relation', async () => {
    const { res, calls } = await run({ Trade: { id: 'r1', name: 'Trade', type: 'relation', relation: {} } });
    expect(res).toEqual({ propertyId: 'r1' });
    expect(calls).toHaveLength(1);
  });
  it('adds a two-way Trade relation when missing', async () => {
    const { res, calls } = await run({ Name: { id: 't', name: 'Name', type: 'title' } });
    expect(res).toEqual({ propertyId: 'new' });
    expect(calls[1]).toEqual({ method: 'PATCH', body: { properties: { Trade: { relation: { data_source_id: 'trades-ds', dual_property: { synced_property_name: 'Moments' } } } } } });
  });
});

describe('ensureColumn', () => {
  it('adds a missing column, and reuses one with the same name', async () => {
    const calls: { method: string; body: unknown }[] = [];
    const impl = (async (_input: URL, init: RequestInit) => {
      calls.push({ method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body as string) : undefined });
      const json = init.method === 'PATCH' ? { properties: { 'Drawdown type': { id: 'new' } } } : { id: 'ds', properties: { Consistency: { id: 'c', name: 'consistency', type: 'number' } } };
      return new Response(JSON.stringify(json), { status: 200 });
    }) as typeof fetch;
    const { ensureColumn } = await import('./trade');
    const client = new NotionClient({ token: 's', fetchImpl: impl, minIntervalMs: 0, sleep: async () => {} });
    expect(await ensureColumn(client, 'ds', 'Consistency', 'number')).toEqual({ propertyId: 'c' });
    expect(await ensureColumn(client, 'ds', 'Drawdown type', 'select', ['Trailing', 'Static'])).toEqual({ propertyId: 'new' });
    expect(calls.at(-1)).toEqual({ method: 'PATCH', body: { properties: { 'Drawdown type': { select: { options: [{ name: 'Trailing' }, { name: 'Static' }] } } } } });
  });
});
