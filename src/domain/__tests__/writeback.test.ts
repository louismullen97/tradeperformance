import { describe, expect, it, vi } from 'vitest';
import { saveLabProject } from '../lab/projects';
import { InMemoryMappingRepository } from '../mapping/repository';
import type { MappingConfig } from '../mapping/types';
import { reviewProgress, reviewState, statusChange } from '../review/tradeReview';
import { InMemoryTradeRepository } from '../trades/repository';
import type { StandardTrade } from '../trades/types';
import { EditConflict, LOCAL_JOURNAL, TradeSync, type SendEdit, type UpdateTradeRequest } from '../trades/writeback';

const trade = (id: string, optional: StandardTrade['optional'] = {}): StandardTrade =>
  ({
    id, trade_date: '2026-03-01', currency_pair: 'EURUSD', setup: 'ICT', risk_percentage: 0.25, result_r: 1, profit_loss_percentage: 0.25, optional,
    source: { kind: 'notion', datasetId: 'ds', datasetName: 'Journal', recordId: id, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {}, recordLastEditedTime: '2026-03-01T10:00:00.000Z' },
  }) as StandardTrade;

const memStorage = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
};

async function setup(send: SendEdit) {
  const trades = new InMemoryTradeRepository();
  const mappings = new InMemoryMappingRepository();
  await mappings.save({
    id: 'm', schemaVersion: 1, source: { kind: 'notion', datasetId: 'ds', datasetName: 'Journal' }, schemaFingerprint: '', createdAt: '', updatedAt: '',
    entries: { setup: { propertyId: 'st' }, review_rating: { propertyId: 'p1' }, lesson: { propertyId: 'p2' }, trade_date: { propertyId: 'd' }, risk_percentage: { propertyId: 'r' }, profit_loss_percentage: { propertyId: 'pl' } },
  } as unknown as MappingConfig);
  await trades.upsertMany([trade('t1')]);
  const storage = memStorage();
  return { trades, storage, sync: new TradeSync(trades, mappings, send, storage) };
}

describe('saving trade edits to Notion', () => {
  it('sends mapped columns by property id, then clears the queue', async () => {
    const sent: UpdateTradeRequest[] = [];
    const { trades, sync } = await setup(async (req) => (sent.push(req), { id: 'pg', url: 'u', lastEditedTime: '2026-03-02T00:00:00.000Z' }));
    await sync.edit(trade('t1'), { review_rating: 4, unmapped: 'x' });
    await sync.flush();
    expect(sent).toEqual([{ dataSourceId: 'ds', pageId: 't1', values: { p1: 4 }, expectedLastEdited: '2026-03-01T10:00:00.000Z' }]);
    expect(sync.stateOf('t1')).toBe('synced');
    const saved = (await trades.list())[0];
    expect(saved.optional).toMatchObject({ review_rating: 4, unmapped: 'x' });
    expect(saved.source.recordLastEditedTime).toBe('2026-03-02T00:00:00.000Z');
  });

  it('a new setup is the trade\'s setup and goes to the Setup column', async () => {
    const sent: UpdateTradeRequest[] = [];
    const { trades, sync } = await setup(async (req) => (sent.push(req), { id: 'pg', url: 'u', lastEditedTime: '2026-03-02T00:00:00.000Z' }));
    await sync.edit(trade('t1'), { setup: ' 3 Touch ' });
    await sync.flush();
    expect(sent[0].values).toEqual({ st: ' 3 Touch ' });
    const saved = (await trades.list())[0];
    expect(saved.setup).toBe('3 Touch');
    expect(saved.optional.setup).toBeUndefined();
  });

  it('a corrected pair, date and risk are the trade\'s own, not extra fields', async () => {
    const { trades, sync } = await setup(async () => ({ id: 'pg', url: 'u', lastEditedTime: '2026-03-02T00:00:00.000Z' }));
    await sync.edit(trade('t1'), { currency_pair: 'AUD/USD', trade_date: '2026-03-03', risk_percentage: 0.5 });
    const saved = (await trades.list())[0];
    expect([saved.currency_pair, saved.trade_date, saved.risk_percentage]).toEqual(['AUD USD', '2026-03-03', 0.5]);
    expect(saved.optional.currency_pair).toBeUndefined();
  });

  it('a second edit from a stale copy of the trade uses the edit time of our own last save', async () => {
    const sent: UpdateTradeRequest[] = [];
    const { sync } = await setup(async (req) => (sent.push(req), { id: 'pg', url: 'u', lastEditedTime: '2026-03-02T00:0' + sent.length + ':00.000Z' }));
    const first = await sync.edit(trade('t1'), { review_rating: 4 });
    await sync.flush();
    await sync.edit(first, { lesson: 'Wait for the close' });
    await sync.flush();
    expect(sent[1].expectedLastEdited).toBe('2026-03-02T00:01:00.000Z');
    expect(sync.stateOf('t1')).toBe('synced');
  });
  it('keeps failed edits queued across reloads and retries them', async () => {
    let online = false;
    const { trades, storage, sync } = await setup(async () => {
      if (!online) throw new Error('offline');
      return { id: 'pg', url: 'u', lastEditedTime: '2026-03-02T00:00:00.000Z' };
    });
    await sync.edit(trade('t1'), { review_rating: 3 });
    await sync.edit(trade('t1'), { lesson: 'Wait for the close' });
    await sync.flush();
    expect(sync.stateOf('t1')).toBe('failed');
    const reloaded = new TradeSync(trades, new InMemoryMappingRepository(), async () => ({ id: 'pg', url: 'u', lastEditedTime: 'x' }), storage);
    expect(reloaded.pending()[0].values).toEqual({ p1: 3, p2: 'Wait for the close' });
    online = true;
    await sync.flush();
    expect(sync.pending()).toEqual([]);
  });

  it('holds a conflict until the user keeps their version', async () => {
    const sent: UpdateTradeRequest[] = [];
    const { sync } = await setup(async (req) => {
      if (req.expectedLastEdited) throw new EditConflict('changed in Notion');
      sent.push(req);
      return { id: 'pg', url: 'u', lastEditedTime: 'y' };
    });
    await sync.edit(trade('t1'), { review_rating: 2 });
    await sync.flush();
    expect(sync.stateOf('t1')).toBe('conflict');
    await sync.flush();
    expect(sent).toEqual([]);
    await sync.flush('t1');
    expect(sent).toHaveLength(1);
    expect(sync.stateOf('t1')).toBe('synced');
  });
});

describe('quick log', () => {
  it('creates the Notion page in column format and keeps a local copy with R worked out', async () => {
    const sent: UpdateTradeRequest[] = [];
    const { trades, sync } = await setup(async (req) => (sent.push(req), { id: 'new', url: 'https://notion.so/new', lastEditedTime: 't' }));
    const pct = (k: string, v: unknown) => (k === 'profit_loss_percentage' ? (v as number) / 100 : (v as never));
    const t = await sync.log({ id: 'ds', name: 'Journal' }, { trade_date: '2026-12-08', currency_pair: 'GBPUSD', setup: '3 Touch', risk_percentage: 0.25, profit_loss_percentage: 0.5, lesson: '' }, pct);
    expect(sent).toEqual([{ dataSourceId: 'ds', values: { d: '2026-12-08', st: '3 Touch', r: 0.25, pl: 0.005 } }]);
    expect(t).toMatchObject({ id: 'notion:ds:new', result_r: 2, profit_loss_percentage: 0.5, source: { recordUrl: 'https://notion.so/new' } });
    expect((await trades.list()).some((x) => x.id === 'notion:ds:new')).toBe(true);
  });

  it('keeps a trade logged to a Lab project out of live stats straight away', async () => {
    const storage = memStorage();
    vi.stubGlobal('localStorage', storage);
    saveLabProject({ datasetId: 'ds', name: '3 Touch backtest', verdict: 'Testing', created: '2026-12-14' }, storage);
    const { trades, sync } = await setup(async () => ({ id: 'p1', url: '', lastEditedTime: 't' }));
    const t = await sync.log({ id: 'ds', name: '3 Touch backtest' }, { trade_date: '2026-12-14', currency_pair: 'GBPUSD', setup: '3 Touch', risk_percentage: 1, profit_loss_percentage: 2 });
    vi.unstubAllGlobals();
    expect((await trades.list()).find((x) => x.id === t.id)?.optional).toMatchObject({ trade_status: 'backtest', trade_source: '3 Touch backtest' });
  });

  it("logs to the Tradelens journal without touching Notion, even when Notion is connected", async () => {
    const sent: UpdateTradeRequest[] = [];
    const { trades, sync } = await setup(async (req) => (sent.push(req), { id: 'x', url: '', lastEditedTime: '' }));
    const t = await sync.log({ id: LOCAL_JOURNAL, name: 'Tradelens journal' }, { trade_date: '2026-12-13', currency_pair: 'GBPUSD', setup: 'A', risk_percentage: 1, profit_loss_percentage: 2 });
    expect(sent).toEqual([]);
    expect(t).toMatchObject({ result_r: 2, source: { kind: 'csv', datasetId: LOCAL_JOURNAL } });
    expect((await trades.list()).map((x) => x.id)).toContain(t.id);
  });

  it('logs into Tradelens only when there is no Notion, with notes and statuses kept', async () => {
    const trades = new InMemoryTradeRepository();
    const sync = new TradeSync(trades, new InMemoryMappingRepository(), null, memStorage());
    const fields = { trade_date: '2026-12-13', currency_pair: 'EURUSD', setup: 'Breakout', risk_percentage: 0.5, profit_loss_percentage: -0.5, trade_status: 'Taken', direction: 'Short' };
    const a = await sync.log({ id: 'tradelens', name: 'Tradelens journal' }, fields, undefined, { notes: ' Chased it ' });
    const b = await sync.log({ id: 'tradelens', name: 'Tradelens journal' }, fields);
    expect(a).toMatchObject({ result_r: -1, source: { kind: 'csv', datasetId: 'tradelens' }, optional: { trade_status: 'taken', direction: 'short', trade_notes: 'Chased it' } });
    expect(a.id).toMatch(/^csv:tradelens:/);
    expect(a.id).not.toBe(b.id);
    expect(await trades.count()).toBe(2);
  });
});

describe('review status', () => {
  it('moves from pending to ready once rated and tagged, and stays reviewed', () => {
    const pending = trade('a', { review_rating: 4 });
    const ready = trade('b', { review_rating: 4, behaviour_tags: ['Patient'] });
    const reviewed = trade('c', { review_status: 'Reviewed' });
    expect([pending, ready, reviewed].map(reviewState)).toEqual(['pending', 'ready', 'reviewed']);
    expect(statusChange(ready)).toBe('Ready for weekly review');
    expect(statusChange(reviewed)).toBeNull();
    expect(reviewProgress([pending, ready, reviewed])).toEqual({ total: 3, pending: 1, ready: 1, reviewed: 1 });
  });
});

describe('telling the page a trade changed', () => {
  it('notifies after a delete, once the trade is gone', async () => {
    const { trades, sync } = await setup(async () => ({ id: 'pg', url: 'u', lastEditedTime: '' }));
    const seen: number[] = [];
    sync.subscribe(() => void trades.list().then((l) => seen.push(l.length)));
    await sync.remove(trade('t1'));
    await Promise.resolve();
    expect(seen).toEqual([0]);
  });
});

describe('a Lab project tag category', () => {
  it('stays a category when named like a field, and its tags are written by column id', async () => {
    const sent: UpdateTradeRequest[] = [];
    const { sync } = await setup(async (req) => (sent.push(req), { id: 'pg', url: 'u', lastEditedTime: 't' }));
    const prop = (id: string, name: string, type: string) => ({ id, name, type, nativeType: type });
    const schema = { datasetId: 'lab', fingerprint: 'f2', properties: [prop('d', 'Date', 'date'), prop('mg', 'Management', 'multi_select')] } as never;
    const cols = await sync.columnsFor('lab', schema);
    expect(cols.management_style).toBe('mg'); // matched to the field before the fix-up
    for (const [k, c] of Object.entries(cols)) if (c === 'mg') await sync.addColumn('lab', k, '', 'Management');
    expect(Object.values(await sync.columnsFor('lab', schema))).not.toContain('mg');
    const t = await sync.log({ id: 'lab', name: 'Lab' }, { trade_date: '2026-12-14', 'custom:Management': ['Manual close'] }, undefined, { columns: { mg: ['Manual close'] } });
    expect(sent.at(-1)).toMatchObject({ values: { d: '2026-12-14', mg: ['Manual close'] } });
    expect(t.optional['custom:Management']).toEqual(['Manual close']);
  });
});
