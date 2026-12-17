import { describe, expect, it } from 'vitest';
import { emptyDaily, LocalStorageDailyRepository } from '../review/daily';

const memory = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
};

describe('daily pair notes', () => {
  it('survive a newer copy coming back from Notion', async () => {
    const repo = new LocalStorageDailyRepository(memory());
    await repo.save({ ...emptyDaily('2027-01-05'), pairs: { EURUSD: { happened: 'Ran to the high' } }, updatedAt: '2027-01-05T10:00:00Z' });
    await repo.upsertMany([{ ...emptyDaily('2027-01-05'), lesson: 'Wait', updatedAt: '2027-01-05T11:00:00Z' }]);
    const e = await repo.get('2027-01-05');
    expect(e?.lesson).toBe('Wait');
    expect(e?.pairs?.EURUSD.happened).toBe('Ran to the high');
  });
});
