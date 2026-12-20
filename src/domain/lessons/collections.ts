import { mirrored } from '../sync/mirror';

/**
 * Knowledge collections: folders (with one level of parts) that hold pages, lessons and clips in your order.
 * Items are `page:<id>`, `lesson:<id>` or `clip:<id>`; an item sits in one collection, or none (Unsorted).
 */
export interface Collection {
  id: string;
  name: string;
  /** Set on a part: the collection it belongs to. */
  parent?: string;
  items: string[];
}
export interface Shelf {
  collections: Collection[];
  /** Items you've opened, for each part's progress. */
  opened: string[];
}

export const SHELF_KEY = 'tradelens.collections.v1';
/** Where a deleted collection's pages, lessons and clips go: out of sight, never lost. Shown only when it holds something. */
export const ARCHIVE = 'archive';

export function loadShelf(storage: Storage | undefined = globalThis.localStorage): Shelf | null {
  try {
    const s = JSON.parse(storage?.getItem(SHELF_KEY) ?? 'null') as Shelf | null;
    return s && Array.isArray(s.collections) ? { collections: s.collections, opened: s.opened ?? [] } : null;
  } catch {
    return null;
  }
}
/** `mirror: false` for the first seeding, so it can't overwrite collections another device already sent. */
export function saveShelf(s: Shelf, storage: Storage | undefined = globalThis.localStorage, mirror = true) {
  try {
    storage?.setItem(SHELF_KEY, JSON.stringify(s));
    if (mirror) mirrored(SHELF_KEY, storage);
  } catch {
    /* storage unavailable */
  }
}

/** First visit: each page type you've used becomes a collection holding those pages. */
export function seedShelf(pages: { id: string; type: string | null }[]): Shelf {
  const by = new Map<string, Collection>();
  for (const p of pages) {
    const name = p.type?.trim();
    if (!name) continue;
    const k = name.toLowerCase();
    if (!by.has(k)) by.set(k, { id: crypto.randomUUID(), name, items: [] });
    by.get(k)!.items.push(`page:${p.id}`);
  }
  return { collections: [...by.values()], opened: [] };
}

export const placeOf = (s: Shelf, item: string) => s.collections.find((c) => c.items.includes(item))?.id ?? null;
/** A collection and its parts. */
export const withParts = (s: Shelf, id: string) => [id, ...s.collections.filter((c) => c.parent === id).map((c) => c.id)];

/** Moves an item into `to` (null = Unsorted), before `before` when that item is there, else at the end. */
export function moveItem(s: Shelf, item: string, to: string | null, before?: string): Shelf {
  return {
    ...s,
    collections: s.collections.map((c) => {
      const items = c.items.filter((i) => i !== item);
      if (c.id !== to) return items.length === c.items.length ? c : { ...c, items };
      const at = before ? items.indexOf(before) : -1;
      return { ...c, items: at < 0 ? [...items, item] : [...items.slice(0, at), item, ...items.slice(at)] };
    }),
  };
}

/** A new collection, or a part of `parent` (parts stay one level deep). */
export function addCollection(s: Shelf, name: string, parent?: string): { shelf: Shelf; id: string } {
  const id = crypto.randomUUID();
  const top = parent ? (s.collections.find((c) => c.id === parent)?.parent ?? parent) : undefined;
  return { shelf: { ...s, collections: [...s.collections, { id, name, ...(top && { parent: top }), items: [] }] }, id };
}

export const renameCollection = (s: Shelf, id: string, name: string): Shelf => ({ ...s, collections: s.collections.map((c) => (c.id === id ? { ...c, name } : c)) });

/** Deletes a collection and its parts; what they held goes to the Archive, so a clip is never lost by tidying up. */
export function removeCollection(s: Shelf, id: string): Shelf {
  if (id === ARCHIVE) return s;
  const gone = s.collections.filter((c) => c.id === id || c.parent === id);
  const held = gone.flatMap((c) => c.items);
  const rest = s.collections.filter((c) => !gone.includes(c));
  const archive = rest.find((c) => c.id === ARCHIVE);
  if (!held.length) return { ...s, collections: rest };
  return {
    ...s,
    collections: archive ? rest.map((c) => (c === archive ? { ...c, items: [...c.items, ...held] } : c)) : [...rest, { id: ARCHIVE, name: 'Archive', items: held }],
  };
}

export const markOpened = (s: Shelf, item: string): Shelf => (s.opened.includes(item) ? s : { ...s, opened: [...s.opened, item] });

/** Puts collection `id` just before `before`, a sibling (both top-level, or parts of the same collection); null = after the last sibling. */
export function moveCollection(s: Shelf, id: string, before: string | null): Shelf {
  const moving = s.collections.find((c) => c.id === id);
  if (!moving || id === before || id === ARCHIVE) return s;
  const rest = s.collections.filter((c) => c.id !== id);
  const siblings = rest.filter((c) => c.parent === moving.parent && c.id !== ARCHIVE);
  const target = before === null ? null : siblings.find((c) => c.id === before);
  if (before !== null && !target) return s;
  const at = target ? rest.indexOf(target) : siblings.length ? rest.indexOf(siblings[siblings.length - 1]) + 1 : rest.length;
  return { ...s, collections: [...rest.slice(0, at), moving, ...rest.slice(at)] };
}

export const topicKey = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The category (top collection) an item is filed in; Unsorted and the Archive have none. */
export function categoryOf(s: Shelf, item: string): string | null {
  const id = placeOf(s, item);
  if (!id || id === ARCHIVE) return null;
  return s.collections.find((c) => c.id === id)?.parent ?? id;
}

/**
 * Each topic belongs to one category: the one whose items use it most, unless it was made inside one (`named`).
 * So Technical analysis, Psychology and Management each keep their own topics.
 */
export function topicHomes(s: Shelf, items: { key: string; topics: string[] }[], named: Record<string, string> = {}): Map<string, string> {
  const n = new Map<string, Map<string, number>>();
  for (const i of items) {
    const c = categoryOf(s, i.key);
    if (c) for (const t of i.topics) {
      const m = n.get(topicKey(t)) ?? new Map<string, number>();
      n.set(topicKey(t), m.set(c, (m.get(c) ?? 0) + 1));
    }
  }
  const out = new Map([...n].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
  for (const [k, c] of Object.entries(named)) if (s.collections.some((x) => x.id === c)) out.set(k, c);
  return out;
}

/** Topics to suggest for an item: those of its own category, plus ones not yet in any. Unsorted items see them all. */
export function topicsFor(s: Shelf, item: string, options: string[], homes: Map<string, string>): string[] {
  const c = categoryOf(s, item);
  return c ? options.filter((t) => (homes.get(topicKey(t)) ?? c) === c) : options;
}
