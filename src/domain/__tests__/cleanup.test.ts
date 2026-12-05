import { describe, expect, it } from 'vitest';
import { foreignDatasets, removeForeignData } from '../centre/cleanup';
import { InMemoryTradeRepository } from '../trades/repository';
import type { StandardTrade } from '../trades/types';

const trade = (id: string, datasetId: string, kind = 'notion'): StandardTrade => ({
  id, trade_date: '2026-03-01', currency_pair: 'EURUSD', setup: 'ICT', risk_percentage: 0.25, result_r: 1, profit_loss_percentage: 0.25, optional: {},
  source: { kind, datasetId, datasetName: datasetId, recordId: id, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
} as StandardTrade);

describe('keeping only live data', () => {
  it('finds demo and switched-off databases, keeps live and CSV data', () => {
    const items = [trade('a', 'live2026'), trade('b', 'demo'), trade('c', 'live2027'), trade('d', 'upload', 'csv')];
    expect(foreignDatasets(items, ['live2026', 'live2027'], ['live2027']).sort()).toEqual(['demo', 'live2027']);
  });

  it('removes those trades and leaves the live journal untouched', async () => {
    const trades = new InMemoryTradeRepository();
    await trades.upsertMany([trade('a', 'live2026'), trade('b', 'demo'), trade('c', 'demo'), trade('d', 'live2027')]);
    const empty = { list: async () => [], removeDataset: async () => 0 };
    const removed = await removeForeignData(
      { trades, flow: empty, daily: empty, playbook: { list: async () => [], replaceDataset: async () => {} } },
      ['live2026', 'live2027'],
      ['live2027'],
    );
    expect(removed).toBe(3);
    expect((await trades.list()).map((t) => t.id)).toEqual(['a']);
  });
});
