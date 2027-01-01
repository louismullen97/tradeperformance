import { mirrored } from '../sync/mirror';
import { uniqueNoCase } from '../text/uniqueNoCase';

/** Your own tag groups ("Positioning", "IE Technicals"), shown as headings in every tag picker. A tag can sit in more than one. */
export interface TagGroup {
  name: string;
  tags: string[];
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
    storage.setItem(KEY, JSON.stringify(groups.map((g) => ({ name: g.name, tags: uniqueNoCase(g.tags) }))));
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
