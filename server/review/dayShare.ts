import type { SharedDay } from '../../src/domain/review/sharedDay';
import { NotionClient } from '../notion/client';
import { pageImages } from '../notion/images';
import { json, type AppEnv } from '../platform/env';

/**
 * Published daily reviews: a snapshot saved when you press Publish, at /d/<random id>.
 * Unpublishing clears it, so the link stops working. Trade charts are read fresh from Notion
 * on each visit, since Notion's image links only last an hour.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const keyOf = (token: string) => `day-share:${token}`;
const dateKey = (date: string) => `day-share-date:${date}`;
const MAX_BYTES = 200_000;

/** GET /api/day-share?date= → the day's link while it's published. Behind the owner login. */
export async function dayShareStatus(request: Request, env: AppEnv): Promise<Response> {
  const date = new URL(request.url).searchParams.get('date') ?? '';
  if (!DATE.test(date)) return json(400, { error: { code: 'bad_request', message: 'Expected ?date=YYYY-MM-DD.' } });
  const token = await env.store.get(dateKey(date));
  return json(200, token ? { path: `/d/${token}` } : {});
}

/** POST /api/day-share { date, on, day } → publishes (or updates) the snapshot, or unpublishes it. */
export async function shareDay(request: Request, env: AppEnv): Promise<Response> {
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return json(413, { error: { code: 'too_large', message: 'This review is too big to publish.' } });
  const b = JSON.parse(raw || 'null') as { date?: string; on?: boolean; day?: SharedDay } | null;
  if (!DATE.test(b?.date ?? '') || typeof b?.on !== 'boolean' || (b.on && b.day?.date !== b.date)) return json(400, { error: { code: 'bad_request', message: 'Expected { date, on, day }.' } });
  const old = await env.store.get(dateKey(b.date!));
  if (!b.on) {
    if (old) await env.store.put(keyOf(old), '');
    await env.store.put(dateKey(b.date!), '');
    return json(200, {});
  }
  const token = old || [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
  await env.store.put(keyOf(token), JSON.stringify(b.day));
  await env.store.put(dateKey(b.date!), token);
  return json(200, { path: `/d/${token}` });
}

/** The published day for a visitor, with fresh chart links; null once unpublished. */
export async function sharedDayFor(token: string, env: AppEnv): Promise<SharedDay | null> {
  const saved = await env.store.get(keyOf(token));
  if (!saved) return null;
  const day = JSON.parse(saved) as SharedDay;
  if (day.trades && env.NOTION_TOKEN) {
    const client = new NotionClient({ token: env.NOTION_TOKEN });
    for (const t of day.trades) {
      if (t.pageId) t.images = (await pageImages(client, t.pageId).catch(() => [])).map((i) => ({ url: i.url, ...(i.name && { name: i.name }) }));
      delete t.pageId;
    }
  }
  return day;
}
