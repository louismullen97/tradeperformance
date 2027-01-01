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

describe('tag groups', () => {
  it('splits tags into your groups, then Other', async () => {
    const { grouped } = await import('./groups');
    const g = [{ name: 'Positioning', tags: ['daily positioning', 'Inline with HTF Trend'] }, { name: 'Empty', tags: ['nope'] }];
    expect(grouped(['Daily Positioning', 'Hover', 'Inline with HTF Trend'], g)).toEqual([
      { name: 'Positioning', tags: ['Daily Positioning', 'Inline with HTF Trend'] },
      { name: 'Other', tags: ['Hover'] },
    ]);
    expect(grouped(['Hover'], [])).toEqual([{ name: '', tags: ['Hover'] }]);
  });
  it('renames across columns, merging and removing', async () => {
    const { renameChanges } = await import('./groups');
    const o = { pre_positive_tags: ['Hover', 'Good entry'], post_positive_tags: ['Good entry'], pre_negative_tags: ['x'] };
    const f = ['pre_positive_tags', 'post_positive_tags', 'pre_negative_tags'];
    expect(renameChanges(o, f, 'Hover', 'good entry')).toEqual({ pre_positive_tags: ['good entry'] });
    expect(renameChanges(o, f, 'Good entry', '')).toEqual({ pre_positive_tags: ['Hover'], post_positive_tags: [] });
  });
});
