import { describe, expect, it } from 'vitest';
import { tradeChanges } from '../../sources/http/db';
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
