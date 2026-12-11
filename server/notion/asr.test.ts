import { describe, expect, it } from 'vitest';
import { periodRange } from '../../src/domain/analytics/review';
import { buildAsr } from '../../src/domain/review/asr';
import type { StandardTrade } from '../../src/domain/trades/types';
import type { NotionDataSource } from '../../src/sources/notion/types';
import { asrProperties, createAsrPage, toNotionBlocks } from './asr';
import { NotionClient } from './client';

let n = 0;
const t = (date: string, r: number, setup: string, opt: Record<string, unknown> = {}): StandardTrade => ({
  id: `a${++n}`, trade_date: date, currency_pair: 'GBPUSD', setup, risk_percentage: 0.25, result_r: r,
  profit_loss_percentage: r * 0.25, optional: opt as StandardTrade['optional'],
  source: { kind: 'notion', datasetId: 'ds', datasetName: 'J', recordId: `a${n}`, recordUrl: `https://notion.so/a${n}`, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
});

const range = periodRange('month', '2026-11-10');
const taken = [
  t('2026-11-03', 2, '3 Touch', { positive_tags: ['Patient entry'] }),
  t('2026-11-05', -1, '2 Touch', { negative_tags: ['Early entry'] }),
  t('2026-11-12', 3, 'V-Shape'),
];
const prevTaken = [t('2026-10-10', -1, '2 Touch')];
const missed = [t('2026-11-07', 2.5, '3 Touch', { trade_status: 'missed', missed_reason: 'Away from desk' })];

const doc = buildAsr({ period: 'month', range, taken, prevTaken, missed, images: ['equity', 'missed'] });

describe('buildAsr', () => {
  it('summarises the period', () => {
    expect(doc.title).toBe('Monthly review · November 2026');
    expect(doc.properties).toMatchObject({ period: 'Monthly', start: '2026-11-01', end: '2026-11-30', netR: 4, trades: 3, netPl: 1 });
    expect(doc.properties.winRate).toBeCloseTo(0.667, 3);
  });
  it('includes scorecard, charts, trades, behaviour, missed and reflection sections', () => {
    const headings = doc.blocks.filter((b) => b.type === 'heading').map((b) => (b as { text: string }).text);
    expect(headings).toEqual(expect.arrayContaining(['Scorecard', 'Equity', 'Setups', 'Best & worst trades', 'Behaviour & tags', 'Missed trades', 'Reflection']));
    const scorecard = doc.blocks.find((b) => b.type === 'table')!;
    expect(scorecard.type === 'table' && scorecard.rows[0].map((c) => c.map((s) => s.text).join(''))).toEqual(['Net R', '+4.00R', '−1.00R', '+5.00R']);
    expect(doc.blocks.filter((b) => b.type === 'image').map((b) => (b as { image: string }).image)).toEqual(['equity', 'missed']);
  });
  it('leaves best & worst out of the weekly review', () => {
    const week = buildAsr({ period: 'week', range: periodRange('week', '2026-11-25'), taken, prevTaken, missed, images: [] });
    expect(week.blocks.some((b) => b.type === 'heading' && b.text === 'Best & worst trades')).toBe(false);
  });
  it('adds forecast vs what you did when there was a forecast', () => {
    const forecast = { days: 1, forecast: 2, taken: { count: 1, r: 2 }, missed: { count: 0, r: 0 }, avoided: 1, bySetup: [{ setup: '2 Touch', forecast: 2, taken: 1, missed: 0, avoided: 1 }], inside: taken.slice(0, 1), unplanned: taken.slice(1) };
    const d = buildAsr({ period: 'month', range, taken, prevTaken, missed, images: [], forecast });
    const i = d.blocks.findIndex((b) => b.type === 'heading' && b.text === 'Forecast vs what you did');
    expect(i).toBeGreaterThan(-1);
    const tables = d.blocks.slice(i).filter((b) => b.type === 'table').slice(0, 2) as { header: string[]; rows: { text: string }[][][] }[];
    expect(tables[0].header).toEqual(['Setup', 'Forecast', 'Taken', 'Missed', 'Avoided']);
    expect(tables[1].rows.map((row) => row[0][0].text)).toEqual(['In your forecast', 'Outside your forecast']);
  });
  it('links trades back to their Notion pages', () => {
    const at = doc.blocks.findIndex((b) => b.type === 'heading' && b.text === 'Best');
    const best = doc.blocks[at + 1];
    expect(best.type === 'bullets' && best.items[0][0]).toMatchObject({ text: 'GBPUSD', link: 'https://notion.so/a3' });
  });
  it('omits the chart section when no images are attached', () => {
    const plain = buildAsr({ period: 'week', range: periodRange('week', '2026-11-10'), taken, prevTaken: [], missed: [] });
    expect(plain.blocks.some((b) => b.type === 'image' || (b.type === 'heading' && b.text === 'Equity'))).toBe(false);
  });
});

describe('Notion conversion', () => {
  it('turns blocks into Notion blocks and drops images that were not uploaded', () => {
    const blocks = toNotionBlocks(doc.blocks, { equity: 'up_1' });
    const images = blocks.filter((b) => b.type === 'image');
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ image: { type: 'file_upload', file_upload: { id: 'up_1' } } });
    const table = blocks.find((b) => b.type === 'table') as { table: { table_width: number; children: unknown[] } };
    expect(table.table.table_width).toBe(4);
    expect(table.table.children).toHaveLength(9);
    const reflection = blocks.filter((b) => b.type === 'paragraph').at(-1) as { paragraph: { rich_text: unknown[] } };
    expect(reflection.paragraph.rich_text).toEqual([]);
  });

  const ds = (properties: Record<string, unknown>): NotionDataSource =>
    ({ object: 'data_source', id: 'd', title: [], last_edited_time: '', properties }) as unknown as NotionDataSource;

  it('fills matching properties by name and type', () => {
    const props = asrProperties(
      ds({
        Name: { id: 't', name: 'Name', type: 'title', title: {} },
        Period: { id: 'p', name: 'Period', type: 'select', select: { options: [] } },
        Date: { id: 'd', name: 'Date', type: 'date', date: {} },
        'Net R': { id: 'r', name: 'Net R', type: 'number', number: { format: 'number' } },
        'Win rate': { id: 'w', name: 'Win rate', type: 'number', number: { format: 'percent' } },
        'P/L %': { id: 'pl', name: 'P/L %', type: 'number', number: { format: 'percent' } },
        Trades: { id: 'n', name: 'Trades', type: 'number', number: { format: 'number' } },
        Notes: { id: 'x', name: 'Notes', type: 'rich_text', rich_text: {} },
      }),
      doc.title,
      doc.properties,
    );
    expect(props).toEqual({
      Name: { title: [expect.objectContaining({ text: { content: 'Monthly review · November 2026', link: null } })] },
      Period: { select: { name: 'Monthly' } },
      Date: { date: { start: '2026-11-01', end: '2026-11-30' } },
      'Net R': { number: 4 },
      'Win rate': { number: 0.667 },
      'P/L %': { number: 0.01 },
      Trades: { number: 3 },
    });
  });
  it('stores win rate as percent points in a plain number column', () => {
    const props = asrProperties(ds({ T: { id: 't', name: 'Title', type: 'title', title: {} }, W: { id: 'w', name: 'Win Rate', type: 'number', number: { format: 'number' } } }), 'x', doc.properties);
    expect(props['Win Rate']).toEqual({ number: 66.7 });
  });
});

describe('createAsrPage', () => {
  it('uploads images, then creates the page under the data source', async () => {
    const calls: { method: string; path: string; body: unknown }[] = [];
    const impl = (async (input: URL, init: RequestInit) => {
      const path = new URL(input).pathname.replace('/v1', '');
      const body = init.body instanceof FormData ? init.body : init.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ method: init.method ?? 'GET', path, body });
      const json =
        path.startsWith('/data_sources/') ? { object: 'data_source', id: 'ds-1', properties: { Name: { id: 't', name: 'Name', type: 'title', title: {} } } }
        : path === '/file_uploads' ? { id: 'fu-1' }
        : path.endsWith('/send') ? { id: 'fu-1', status: 'uploaded' }
        : { id: 'page-1', url: 'https://www.notion.so/page-1' };
      return new Response(JSON.stringify(json), { status: 200 });
    }) as unknown as typeof fetch;
    const client = new NotionClient({ token: 's', fetchImpl: impl, minIntervalMs: 0, sleep: async () => {} });

    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
    const result = await createAsrPage(client, { dataSourceId: '11111111-2222-3333-4444-555555555555', document: doc, images: [{ key: 'equity', filename: 'equity.png', base64: png }] });

    expect(result).toEqual({ id: 'page-1', url: 'https://www.notion.so/page-1' });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /data_sources/11111111-2222-3333-4444-555555555555', 'POST /file_uploads', 'POST /file_uploads/fu-1/send', 'POST /pages']);
    expect(calls[2].body).toBeInstanceOf(FormData);
    const page = calls[3].body as { parent: unknown; children: { type: string }[] };
    expect(page.parent).toEqual({ type: 'data_source_id', data_source_id: 'ds-1' });
    expect(page.children.filter((c) => c.type === 'image')).toHaveLength(1);
  });

  it('does not retry a page create after a server error', async () => {
    let posts = 0;
    const impl = (async (input: URL) => {
      const path = new URL(input).pathname;
      if (path.includes('/data_sources/')) return new Response(JSON.stringify({ id: 'ds', properties: {} }));
      posts++;
      return new Response(JSON.stringify({ code: 'internal_server_error', message: 'boom' }), { status: 500 });
    }) as unknown as typeof fetch;
    const client = new NotionClient({ token: 's', fetchImpl: impl, minIntervalMs: 0, sleep: async () => {} });
    await expect(createAsrPage(client, { dataSourceId: 'x', document: doc, images: [] })).rejects.toThrow('boom');
    expect(posts).toBe(1);
  });
});

describe('buildAsr with Moments', () => {
  const skip = (id: string, emotions: string[], outcome: string) => ({
    id, loggedAt: '2026-11-04T09:00:00+00:00', type: 'Avoided' as const, title: null, pair: 'EURUSD', setup: '3 Touch', emotions, thoughts: null, actingOnIt: null,
    profitableResponse: null, outcome, outcomeR: null, updates: null, tradeId: null, source: { kind: 'notion' as const, datasetId: 'd', datasetName: 'Daily Log', recordId: id },
  });
  it('adds You vs old you (counting only good skips) and skips by emotion', () => {
    const d = buildAsr({ period: 'month', range, taken, prevTaken, missed, images: ['oldyou'], moments: [skip('1', ['News risk'], 'Good skip'), skip('2', ['News risk'], 'Good skip'), skip('3', ['Hesitant'], 'Missed')] });
    const text = JSON.stringify(d.blocks);
    expect(text).toContain('You avoided 2 trades you should have avoided. Old you took them.');
    expect(d.blocks.some((b) => b.type === 'image' && b.image === 'oldyou')).toBe(true);
    expect(text).toContain('Your skips by emotion');
    expect(text).toContain('News risk');
  });
  it('leaves both out when nothing was settled', () => {
    const text = JSON.stringify(buildAsr({ period: 'week', range, taken, prevTaken, missed, moments: [skip('1', ['Calm'], null as unknown as string)] }).blocks);
    expect(text).not.toContain('old you');
    expect(text).not.toContain('by emotion');
  });
});

import { tradeToggle } from '../../src/domain/review/asr';

describe('weekly report trade dropdowns', () => {
  const trade = t('2026-11-24', 2, '3 Touch', {
    execution_rating: 4, review_rating: 3, pre_positive_tags: ['Inline with HTF Trend'], pre_negative_tags: [], pre_psychology_tags: ['FOMO'],
    post_positive_tags: [], post_negative_tags: ['Early entry'], post_psychology_tags: ['Followed plan'], observations: 'Respected the 4H level twice',
  });
  const words = (b: unknown) => JSON.stringify(b).match(/"text":"[^"]*"/g)!.map((x) => x.slice(8, -1)).join('');
  it('shows the trade line with ratings, then before vs after and the notes', () => {
    const block = tradeToggle(trade);
    expect(block.type).toBe('toggle');
    const text = words(block);
    expect(text).toContain('4★ → 3★');
    expect(text).toContain('Before the trade  ★★★★☆Positive: Inline with HTF TrendPsychology: FOMO');
    expect(text).toContain('After the trade  ★★★☆☆Negative: Early entryPsychology: Followed plan');
    expect(text).toContain('Observations: Respected the 4H level twice');
  });
  it('becomes a Notion toggle with its children nested', () => {
    const [b] = toNotionBlocks([tradeToggle(trade)], {}) as { type: string; toggle: { children: { type: string }[] } }[];
    expect(b.type).toBe('toggle');
    expect(b.toggle.children.map((c) => c.type)).toEqual(['paragraph', 'bulleted_list_item', 'bulleted_list_item', 'paragraph', 'bulleted_list_item', 'bulleted_list_item', 'paragraph']);
  });
  it('lists a week of trades and missed trades as dropdowns', () => {
    const week = periodRange('week', '2026-11-24');
    const doc = buildAsr({ period: 'week', range: week, taken: [trade], prevTaken: [], missed: [t('2026-11-25', 1.5, 'V-Shape', { trade_status: 'missed', missed_reason: 'Hesitation' })] });
    expect(doc.blocks.filter((b) => b.type === 'toggle')).toHaveLength(2);
    expect(words(doc.blocks.filter((b) => b.type === 'toggle')[1])).toContain('Missed because: Hesitation');
  });
});
