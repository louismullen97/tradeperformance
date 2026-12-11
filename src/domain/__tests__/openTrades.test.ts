import { describe, expect, it } from 'vitest';
import { TRADE_FIELDS } from '../fields/registry';
import { createSuggestedConfig } from '../mapping/config';
import { validateRecords } from '../validation/validate';
import type { SourceDataset, SourceProperty, SourceRecord, SourceSchema } from '../source/types';
import { isOpen, isTaken, tradeStatus } from '../trades/status';
import { dayChecklist } from '../review/today';
import type { StandardTrade } from '../trades/types';

const prop = (id: string, name: string, type: SourceProperty['type'], nativeType: string = type): SourceProperty => ({ id, name, type, nativeType });
const props = [prop('d', 'Date', 'date'), prop('p', 'Pair', 'text', 'rich_text'), prop('s', 'Setup Type', 'select'), prop('k', 'Risk %', 'number'), prop('r', 'Result R', 'number'), prop('l', 'P/L %', 'number'), prop('t', 'Trade Status', 'select')];
const schema: SourceSchema = { datasetId: 'ds', properties: props, fingerprint: 'f' };
const dataset: SourceDataset = { id: 'ds', kind: 'notion', name: 'Journal', recordCount: 2 };
const row = (id: string, status: string, pl?: number): SourceRecord => ({
  id,
  values: {
    d: { kind: 'date', start: '2026-12-01', end: null },
    p: { kind: 'text', text: 'EURUSD' },
    s: { kind: 'select', name: '3 Touch' },
    k: { kind: 'number', number: 1 },
    r: pl === undefined ? { kind: 'empty' } : { kind: 'number', number: pl },
    l: pl === undefined ? { kind: 'empty' } : { kind: 'number', number: pl },
    t: { kind: 'select', name: status },
  },
});

describe('open trades', () => {
  it('imports an open trade without a result, but still rejects a closed one without it', () => {
    const config = createSuggestedConfig(dataset, schema, TRADE_FIELDS);
    const report = validateRecords([row('a', 'Open'), row('b', 'Taken')], props, config, TRADE_FIELDS);
    const [open, closed] = report.records;
    expect(open.values).toMatchObject({ trade_status: 'open', result_r: 0, profit_loss_percentage: 0 });
    expect(open.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(closed.issues.some((i) => i.code === 'missing_required')).toBe(true);
  });

  it('keeps open trades out of taken trades and shows them as live on the Dashboard', () => {
    const t = { optional: { trade_status: 'open' } } as unknown as StandardTrade;
    expect([isOpen(t), isTaken(t), tradeStatus(t)]).toEqual([true, false, 'open']);
    expect(dayChecklist('2026-12-05', { taken: [], open: [t, t], moments: [], forecastPairs: null, dailyLogged: true, openObjectives: 0 }).trade).toEqual({ need: false, done: false, live: true, summary: '2 open' });
  });
});
