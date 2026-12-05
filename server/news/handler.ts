import { json, type KeyValueStore } from '../platform/env';
import { NewsCache } from './cache';
import { FairEconomyWeeklyProvider } from './provider';

let cache: { store: KeyValueStore; cache: NewsCache } | null = null;

/** GET /api/news?from=YYYY-MM-DD&to=YYYY-MM-DD → { events, stale, error? } */
export async function handleNewsApi(request: Request, store: KeyValueStore): Promise<Response> {
  if (cache?.store !== store) cache = { store, cache: new NewsCache(new FairEconomyWeeklyProvider(), store) };
  const url = new URL(request.url);
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const from = url.searchParams.get('from') ?? undefined;
  const to = url.searchParams.get('to') ?? undefined;
  if ((from && !iso.test(from)) || (to && !iso.test(to))) return json(400, { error: 'from/to must be YYYY-MM-DD' });
  return json(200, await cache.cache.events(from, to));
}
