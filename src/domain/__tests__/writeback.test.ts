import { describe, expect, it } from 'vitest';
import { InMemoryMappingRepository } from '../mapping/repository';
import type { MappingConfig } from '../mapping/types';
import { reviewProgress, reviewState, statusChange } from '../review/tradeReview';
import { InMemoryTradeRepository } from '../trades/repository';
import type { StandardTrade } from '../trades/types';
import { EditConflict, TradeSync, type SendEdit, type UpdateTradeRequest } from '../trades/writeback';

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
    entries: { review_rating: { propertyId: 'p1' }, lesson: { propertyId: 'p2' } },
  } as unknown as MappingConfig);
  await trades.upsertMany([trade('t1')]);
  const storage = memStorage();
  return { trades, storage, sync: new TradeSync(trades, mappings, send, storage) };
}

describe('saving trade edits to Notion', () => {
  it('sends mapped columns by property id, then clears the queue', async () => {
    const sent: UpdateTradeRequest[] = [];
    const { trades, sync } = await setup(async (req) => (sent.push(req), { lastEditedTime: '2026-03-02T00:00:00.000Z' }));
    await sync.edit(trade('t1'), { review_rating: 4, unmapped: 'x' });
    await sync.flush();
    expect(sent).toEqual([{ dataSourceId: 'ds', pageId: 't1', values: { p1: 4 }, expectedLastEdited: '2026-03-01T10:00:00.000Z' }]);
    expect(sync.stateOf('t1')).toBe('synced');
    const saved = (await trades.list())[0];
    expect(saved.optional).toMatchObject({ review_rating: 4, unmapped: 'x' });
    expect(saved.source.recordLastEditedTime).toBe('2026-03-02T00:00:00.000Z');
  });

  it('keeps failed edits queued across reloads and retries them', async () => {
    let online = false;
    const { trades, storage, sync } = await setup(async () => {
      if (!online) throw new Error('offline');
      return { lastEditedTime: '2026-03-02T00:00:00.000Z' };
    });
    await sync.edit(trade('t1'), { review_rating: 3 });
    await sync.edit(trade('t1'), { lesson: 'Wait for the close' });
    await sync.flush();
    expect(sync.stateOf('t1')).toBe('failed');
    const reloaded = new TradeSync(trades, new InMemoryMappingRepository(), async () => ({ lastEditedTime: 'x' }), storage);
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
      return { lastEditedTime: 'y' };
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
