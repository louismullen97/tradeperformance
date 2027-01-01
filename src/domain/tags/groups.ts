import { mirrored } from '../sync/mirror';
import { uniqueNoCase } from '../text/uniqueNoCase';

/** Your own tag groups ("Positioning", "IE Technicals"), shown as headings in every tag picker. A tag can sit in more than one. */
export interface TagGroup {
  name: string;
  tags: string[];
  /** The tag list it belongs to. Older groups have none and apply to every list. */
  list?: TagList;
}
export type TagList = 'positive' | 'negative' | 'additional' | 'management' | 'psychology';

/** The tag lists as a trade shows them, with the columns each reads. */
export const TAG_LISTS: { key: TagList; label: string; fields: string[] }[] = [
  { key: 'positive', label: 'Technicals · Positive', fields: ['pre_positive_tags', 'post_positive_tags', 'positive_tags', 'technical_tags'] },
  { key: 'negative', label: 'Technicals · Negative', fields: ['pre_negative_tags', 'post_negative_tags', 'negative_tags'] },
  { key: 'additional', label: 'Technicals · Additional', fields: ['additional_tags'] },
  { key: 'management', label: 'Management', fields: ['management_tags'] },
  { key: 'psychology', label: 'Psychology', fields: ['pre_psychology_tags', 'during_psychology_tags', 'post_psychology_tags', 'psychology_tags', 'behaviour_tags', 'psychology_review_tags'] },
];

/** Which list a picker is, from its label ("Positive technicals", "Before"...); null when it's none of them. */
export function listOfPicker(label: string): TagList | null {
  const l = label.toLowerCase();
  if (l.startsWith('positive')) return 'positive';
  if (l.startsWith('negative')) return 'negative';
  if (l.startsWith('management')) return 'management';
  if (l.startsWith('additional')) return 'additional';
  return /^(psychology|before|during|after|behaviour)/.test(l) ? 'psychology' : null;
}
const KEY = 'tradelens.tagGroups.v1';

export function tagGroups(storage: Storage = localStorage): TagGroup[] {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((g): g is TagGroup => typeof g?.name === 'string' && Array.isArray(g.tags)) : [];
  } catch {
    return [];
  }
}

export function saveTagGroups(groups: TagGroup[], storage: Storage = localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(groups.map((g) => ({ name: g.name, tags: uniqueNoCase(g.tags), ...(g.list ? { list: g.list } : {}) }))));
    mirrored(KEY, storage);
  } catch {
    /* storage blocked */
  }
}

/** Splits a picker's tags into your groups, in your order, then "Other" for the rest. Groups with none of these tags are left out. */
export function grouped(tags: string[], groups: TagGroup[]): { name: string; tags: string[] }[] {
  const lc = (s: string) => s.toLowerCase();
  const out = groups.map((g) => ({ name: g.name, tags: tags.filter((t) => g.tags.some((x) => lc(x) === lc(t))) })).filter((g) => g.tags.length);
  const placed = new Set(out.flatMap((g) => g.tags));
  const other = tags.filter((t) => !placed.has(t));
  return other.length ? [...out, { name: out.length ? 'Other' : '', tags: other }] : out;
}

/** The changes that rename `from` to `to` on one trade, across every tag column (merging if it already has `to`). */
export function renameChanges(optional: Record<string, unknown>, fields: readonly string[], from: string, to: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const k of fields) {
    const v = optional[k];
    if (Array.isArray(v) && v.includes(from)) out[k] = uniqueNoCase(v.map((x) => (x === from ? to : x)).filter(Boolean) as string[]);
  }
  return out;
}
