import { describe, expect, it } from 'vitest';
import { createTradeTarget } from '../import/targets';
import { InMemoryTradeRepository } from '../trades/repository';
import type { StandardTrade } from '../trades/types';
import type { ValidationReport } from '../validation/types';
import type { MappingConfig } from '../mapping/types';
import type { SourceDataset } from '../source/types';

const trade = (id: string, datasetId = 'ds') =>
  ({ id, trade_date: '2026-12-12', currency_pair: 'AUDCAD', setup: 'X', risk_percentage: 1, profit_loss_percentage: 0, result_r: 0, optional: {}, source: { kind: 'notion', datasetId } }) as unknown as StandardTrade;

describe('syncing a Notion journal', () => {
  it('drops trades whose page was deleted in Notion, and only from that journal', async () => {
    const repo = new InMemoryTradeRepository();
    await repo.upsertMany([trade('notion:ds:kept'), trade('notion:ds:gone'), trade('notion:other:x', 'other')]);
    const report = { datasetId: 'ds', records: [{ record: { id: 'kept', values: {} }, status: 'excluded', values: {}, cells: {}, issues: [] }], counts: { total: 1, valid: 0, attention: 0, excluded: 1 }, issueCounts: {}, columnNotes: {} } as unknown as ValidationReport;
    await createTradeTarget(repo).commit(report, {}, { id: 'ds', name: 'Journal', kind: 'notion' } as SourceDataset, { id: 'm', entries: {} } as unknown as MappingConfig);
    expect((await repo.list()).map((t) => t.id).sort()).toEqual(['notion:ds:kept', 'notion:other:x']);
  });
});
