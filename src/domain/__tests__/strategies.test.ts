import { describe, expect, it } from 'vitest';
import { JOURNALS } from '../sim/strategies';
import { runSim } from '../sim/run';

// Simulated journals for six trading styles, run through the real import and analyses (see SIMULATION.md).
describe('simulated trading styles', () => {
  for (const make of JOURNALS) {
    const j = make();
    it(`${j.name}: imports and finds every planted pattern`, () => {
      const r = runSim(j);
      expect(r.checks.filter((c) => !c.pass)).toEqual([]);
      // Only rows that truly can't be used are left out (the beginner's trades with no risk and no R).
      expect(r.imported).toBeGreaterThanOrEqual(r.records * 0.8);
    });
  }
});

describe('look-alike trades', () => {
  it('keeps a look-alike Notion page but leaves out a pasted duplicate row', async () => {
    const { defaultDecision } = await import('../import/importService');
    const dup = { status: 'attention', duplicateOfRecordId: 'a', issues: [], values: {}, cells: {} } as never as Parameters<typeof defaultDecision>[0];
    expect(defaultDecision({ ...dup, record: { id: 'b', url: 'https://www.notion.so/b', values: {} } })).toBe('include');
    expect(defaultDecision({ ...dup, record: { id: 'b', values: {} } })).toBe('exclude');
  });
});

describe('feeling words', () => {
  it('reads common negative feelings as mistakes, and Patient as good', async () => {
    const { psychologyTone } = await import('../tags/tags');
    expect(['Impatient', 'Nervous', 'Stressed', 'Panicked', 'Bored'].map(psychologyTone)).toEqual(['bad', 'bad', 'bad', 'bad', 'bad']);
    expect(psychologyTone('Patient')).toBe('good');
  });
});

describe('a "P/L" column', () => {
  it('stays money when it holds amounts, and becomes P/L % when it holds percentages', async () => {
    const { TRADE_FIELDS } = await import('../fields/registry');
    const { createSuggestedConfig } = await import('../mapping/config');
    const { schemaFingerprint } = await import('../source/types');
    const { validateRecords } = await import('../validation/validate');
    const props = [
      { id: 'd', name: 'Date', type: 'date', nativeType: 'date' }, { id: 'p', name: 'Pair', type: 'select', nativeType: 'select' }, { id: 's', name: 'Setup', type: 'select', nativeType: 'select' },
      { id: 'k', name: 'Risk', type: 'number', nativeType: 'number' }, { id: 'r', name: 'R', type: 'number', nativeType: 'number' }, { id: 'pl', name: 'P/L', type: 'number', nativeType: 'number' },
    ] as never[];
    const rows = (pl: (r: number) => number) =>
      [2, -1, 1.5, -1, 3, -0.5].map((r, i) => ({ id: `t${i}`, url: `u${i}`, values: { d: { kind: 'date', start: '2026-12-01', end: null }, p: { kind: 'select', name: 'EURUSD' }, s: { kind: 'select', name: 'ORB' }, k: { kind: 'number', number: 0.5 }, r: { kind: 'number', number: r }, pl: { kind: 'number', number: pl(r) } } })) as never[];
    const ds = { id: 'x', kind: 'notion' as const, name: 'J', recordCount: 6 };
    const config = createSuggestedConfig(ds, { datasetId: 'x', properties: props, fingerprint: schemaFingerprint(props) }, TRADE_FIELDS);
    const percent = validateRecords(rows((r) => r * 0.5), props, config, TRADE_FIELDS);
    expect(percent.records[0].values.profit_loss_percentage).toBe(1);
    expect(percent.records[0].values).not.toHaveProperty('profit_loss_amount');
    const money = validateRecords(rows((r) => r * 250), props, config, TRADE_FIELDS);
    expect(money.records[0].values).toMatchObject({ profit_loss_amount: 500, profit_loss_percentage: 1 });
  });
});
