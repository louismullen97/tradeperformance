import { describe, expect, it, vi } from 'vitest';
import { pullTrades, tradeChanges } from '../../sources/http/db';
import { InMemoryTradeRepository } from '../trades/repository';
import { toTradeRow } from '../db/tradeRow';
import type { StandardTrade } from '../trades/types';

const t = (n: number, r = 1): StandardTrade => ({
  id: `notion:ds:p${n}`, trade_date: '2026-12-01', currency_pair: 'EURUSD', setup: '3 Touch', risk_percentage: 0.25, result_r: r, profit_loss_percentage: r / 4, optional: {},
  source: { kind: 'notion', datasetId: 'ds', datasetName: 'J', recordId: `p${n}`, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
});
const sentFor = (trades: StandardTrade[]) => Object.fromEntries(trades.map((x) => [x.id, toTradeRow(x).import_hash]));

describe('copying trades to the database', () => {
  it('sends only changed trades and real deletes', () => {
    const all = [t(1), t(2), t(3), t(4)];
    const c = tradeChanges([t(1), t(2, 5), t(3)], sentFor(all));
    expect(c.rows.map((r) => r.id)).toEqual(['notion:ds:p2']);
    expect(c.removed).toEqual(['notion:ds:p4']);
  });
  it("doesn't delete everything when the local list was wiped", () => {
    const all = [t(1), t(2), t(3), t(4)];
    expect(tradeChanges([], sentFor(all)).removed).toEqual([]);
    expect(tradeChanges([t(1)], sentFor(all)).removed).toEqual([]);
  });
});

describe('trades logged in another browser', () => {
  it('come in from the database, and only those', async () => {
    const logged = { ...t(9), id: 'csv:tradelens:x9' };
    const rows = [toTradeRow(t(1)), toTradeRow(logged)];
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ seq: 2, more: false, changes: { trades: rows } })));
    const repo = new InMemoryTradeRepository();
    expect(await pullTrades(repo, { seqKey: 'test.seq', only: (id) => id.includes(':tradelens:') })).toBe(1);
    expect((await repo.list()).map((x) => x.id)).toEqual(['csv:tradelens:x9']);
    vi.unstubAllGlobals();
  });
});
