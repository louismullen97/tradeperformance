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
