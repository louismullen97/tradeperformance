import { describe, expect, it } from 'vitest';
import { isHQ } from '../trades/hq';
import type { StandardTrade } from '../trades/types';

const t = (optional: Record<string, unknown>) => ({ optional }) as unknown as StandardTrade;

describe('HQ trades', () => {
  it('needs only no Invalid grade, whatever the rating', () => {
    expect([t({ execution_rating: 3.5 }), t({ execution_rating: 4, trade_grade: 'Lower Risk' }), t({ execution_rating: 3 }), t({ execution_rating: 5, trade_grade: 'Invalid' }), t({})].map(isHQ)).toEqual([true, true, true, false, true]);
  });
});

describe('Location and Grade columns', () => {
  it('map to their own fields, leaving Rating(1-5) as the rating', async () => {
    const { suggestMappings } = await import('../mapping/suggest');
    const { TRADE_FIELDS } = await import('../fields/registry');
    const p = (id: string, name: string, type: 'select' | 'number') => ({ id, name, type, nativeType: type, ...(type === 'select' && { options: ['A'] }) });
    const m = suggestMappings(TRADE_FIELDS, [p('l', 'Location', 'select'), p('g', 'Grade', 'select'), p('r', 'Rating(1-5)', 'number')]);
    expect([m.trade_location?.propertyId, m.trade_grade?.propertyId, m.execution_rating?.propertyId]).toEqual(['l', 'g', 'r']);
  });
});
