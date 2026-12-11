import type { TradeImage } from '../../domain/trades/images';
import { EditConflict, type UpdateTradeRequest } from '../../domain/trades/writeback';
import type { CreateAsrRequest } from '../../domain/review/asr';

export interface PublishedReview {
  id: string;
  url: string;
}

/** Sends an ASR to the backend, which creates the page in Notion. */
export async function publishReview(baseUrl: string, body: CreateAsrRequest): Promise<PublishedReview> {
  const res = await fetch(`${baseUrl}/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (json as { error?: { message?: string } } | null)?.error?.message;
    throw new Error(message ?? `Couldn't create the review (HTTP ${res.status}).`);
  }
  return json as PublishedReview;
}

/** Creates or updates the day's page in a Notion Daily ASR database. */
export async function syncDailyReview(baseUrl: string, body: import('../../domain/review/daily').SyncDailyRequest): Promise<PublishedReview & { created: boolean }> {
  const res = await fetch(`${baseUrl}/daily`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (json as { error?: { message?: string } } | null)?.error?.message;
    throw new Error(message ?? `Couldn't save to Notion (HTTP ${res.status}).`);
  }
  return json as PublishedReview & { created: boolean };
}

/** Creates, updates or archives one plan item's page in a Notion Plans database. */
export async function syncPlanItem(baseUrl: string, body: import('../../domain/review/daily').SyncPlanRequest): Promise<PublishedReview> {
  const res = await fetch(`${baseUrl}/plans`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (json as { error?: { message?: string } } | null)?.error?.message;
    throw new Error(message ?? `Couldn't sync to Notion (HTTP ${res.status}).`);
  }
  return json as PublishedReview;
}

/** Sends a trade edit to its Notion page. A 409 means Notion has a newer version. */
export async function sendTradeEdit(baseUrl: string, body: UpdateTradeRequest): Promise<{ id: string; url: string; lastEditedTime: string }> {
  const res = await fetch(`${baseUrl}/trades`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  const message = (json as { error?: { message?: string } } | null)?.error?.message;
  if (res.status === 409) throw new EditConflict(message ?? 'Changed in Notion since your last sync.');
  if (!res.ok) throw new Error(message ?? `Couldn't save to Notion (HTTP ${res.status}).`);
  return json as { id: string; url: string; lastEditedTime: string };
}

/** Moves a Notion page of `dataSourceId` to Notion's trash (restorable there for 30 days). */
export async function trashPage(baseUrl: string, dataSourceId: string, pageId: string): Promise<void> {
  const res = await fetch(`${baseUrl}/trash`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ dataSourceId, pageId }) });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? `Couldn't delete in Notion (HTTP ${res.status}).`);
}

/** Adds the Daily Log's "Trade" relation column if it's missing; returns its property id. */
export async function ensureTradeRelation(baseUrl: string, dataSourceId: string, tradesDataSourceId: string): Promise<string> {
  const res = await fetch(`${baseUrl}/relations`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ dataSourceId, tradesDataSourceId }) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error((json as { error?: { message?: string } } | null)?.error?.message ?? `Couldn't add the Trade column (HTTP ${res.status}).`);
  return (json as { propertyId: string }).propertyId;
}

/** Adds a column to a Notion database if it has none by that name; returns its property id. */
export async function ensureColumn(baseUrl: string, dataSourceId: string, name: string, type: 'number' | 'rich_text' | 'date' | 'select' | 'multi_select' | 'checkbox', options?: string[]): Promise<string> {
  const res = await fetch(`${baseUrl}/columns`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ dataSourceId, name, type, options }) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error((json as { error?: { message?: string } } | null)?.error?.message ?? `Couldn't add the "${name}" column (HTTP ${res.status}).`);
  return (json as { propertyId: string }).propertyId;
}

/** A trade page's screenshots with fresh links (GET /pages/:id/images). */
export async function fetchTradeImages(baseUrl: string, pageId: string): Promise<TradeImage[]> {
  const res = await fetch(`${baseUrl}/pages/${encodeURIComponent(pageId)}/images`, { headers: { Accept: 'application/json' } });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error((json as { error?: { message?: string } } | null)?.error?.message ?? `Couldn't load the screenshots (HTTP ${res.status}).`);
  return json as TradeImage[];
}
