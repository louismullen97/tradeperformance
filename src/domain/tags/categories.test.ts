import { describe, expect, it } from 'vitest';
import { analysedTagGroups, isManagement } from './tags';
import { ownCategories } from '../centre/sync';
import type { StandardTrade } from '../trades/types';
import type { MappingConfig } from '../mapping/types';

const trade = { id: 'x', optional: { 'custom:HTF context': ['Continuation'], 'custom:Outcome': ['Hit 5R'], 'custom:Management signals': ['Pullback 10-30%'] } } as unknown as StandardTrade;

describe('Lab tag categories', () => {
  it('keeps outcomes out of the analysis and management out of "All"', () => {
    const groups = analysedTagGroups([trade]).map((g) => g.label);
    expect(groups).toEqual(['HTF context', 'Management signals']);
    expect(analysedTagGroups([trade]).filter((g) => !isManagement(g)).map((g) => g.label)).toEqual(['HTF context']);
  });
  it('never folds a project column into the journal tag groups', () => {
    const e = (id: string) => ({ fieldKey: '', propertyId: id, propertyNameSnapshot: id, origin: 'auto', confidence: 0.6 });
    const out = ownCategories({ entries: { technical_tags: e('HTF context'), tags: e('Tags'), setup: e('Setup') } } as unknown as MappingConfig);
    expect([out.entries.technical_tags.propertyId, out.entries.tags.propertyId, out.entries.setup.propertyId]).toEqual([null, 'Tags', 'Setup']);
  });
});
