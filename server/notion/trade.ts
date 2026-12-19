import type { UpdateTradeRequest } from '../../src/domain/trades/writeback';
import type { TradeFieldValue } from '../../src/domain/trades/types';
import type { NotionPropertySchema } from '../../src/sources/notion/types';
import { decodeBase64, MAX_IMAGE_BYTES } from './asr';
import { NotionApiError, type NotionClient } from './client';

export type { UpdateTradeRequest };

const text = (v: TradeFieldValue) => (v === null || v === undefined ? '' : Array.isArray(v) ? v.join(', ') : String(v));
const list = (v: TradeFieldValue) => (Array.isArray(v) ? v : v === null || v === '' ? [] : [String(v)]).map((s) => s.replace(/,/g, ' ').trim()).filter(Boolean);
// Notion caps each text piece at 2,000 characters and a property at 100 pieces.
const rich = (v: TradeFieldValue) => (text(v).match(/[\s\S]{1,2000}/g) ?? []).slice(0, 100).map((content) => ({ type: 'text', text: { content } }));

/** One trade value in the shape Notion expects for the column's type. New select/multi-select names become new options. */
export function toNotionValue(type: string, v: TradeFieldValue): unknown {
  switch (type) {
    case 'multi_select':
      return { multi_select: list(v).map((name) => ({ name })) };
    case 'select':
      return { select: text(v) ? { name: list(v)[0] } : null };
    case 'status':
      return { status: text(v) ? { name: text(v) } : null };
    case 'number':
      return { number: typeof v === 'number' && Number.isFinite(v) ? v : null };
    case 'rich_text':
      return { rich_text: rich(v) };
    case 'title':
      return { title: rich(v) };
    case 'date':
      return { date: text(v) ? { start: text(v) } : null };
    case 'url':
      return { url: text(v) || null };
    case 'checkbox':
      return { checkbox: !!text(v) && text(v) !== 'No' };
    case 'relation':
      // Page ids, e.g. the trade a Moment became.
      return { relation: text(v).split(/[,\s]+/).flatMap((id) => (/^[0-9a-f-]{32,36}$/i.test(id) ? [{ id }] : [])) };
    default:
      throw new Error(`Taurus can't edit "${type}" columns. Change this one in Notion.`);
  }
}

const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** "EUR USD" is written as the column's existing "EUR/USD" option, so Notion doesn't gain a second one. */
const sameOption = (prop: NotionPropertySchema, v: string) =>
  (prop.type === 'select' && prop.select.options.find((o) => squash(o.name) === squash(v) && squash(v))?.name) || v;

/** Updates columns on a trade's journal page, or logs a new trade when there's no `pageId`. `values` is keyed by Notion property id, so renamed columns still work. */
export async function updateTradePage(client: NotionClient, req: UpdateTradeRequest): Promise<{ id: string; url: string; lastEditedTime: string }> {
  const ds = await client.retrieveDataSource(req.dataSourceId);
  const byId = new Map((Object.values(ds.properties) as NotionPropertySchema[]).map((p) => [p.id, p]));
  const properties: Record<string, unknown> = {};
  for (const [id, value] of Object.entries(req.values)) {
    const prop = byId.get(id);
    if (!prop) throw new Error('A column this edit uses no longer exists in your journal. Sync, then try again.');
    properties[prop.name] = toNotionValue(prop.type, prop.type === 'select' && typeof value === 'string' ? sameOption(prop, value) : value);
  }
  if (!req.pageId) {
    const page = await client.request<{ id: string; url: string; last_edited_time: string }>('POST', '/pages', { parent: { type: 'data_source_id', data_source_id: ds.id }, properties });
    await appendBody(client, page.id, req);
    return { id: page.id, url: page.url, lastEditedTime: page.last_edited_time };
  }
  if (req.expectedLastEdited) {
    // shortcut: Notion rounds last_edited_time to the minute, so a Notion edit in the same minute isn't caught; upgrade with webhooks.
    const current = await client.request<{ last_edited_time: string }>('GET', `/pages/${req.pageId}`);
    if (Date.parse(current.last_edited_time) > Date.parse(req.expectedLastEdited))
      throw new NotionApiError(409, 'conflict', 'This trade was changed in Notion after your last sync.');
  }
  type Page = { id: string; url: string; last_edited_time: string };
  // Photos or notes only: nothing to change on the columns.
  const page = Object.keys(properties).length ? await client.request<Page>('PATCH', `/pages/${req.pageId}`, { properties }) : await client.request<Page>('GET', `/pages/${req.pageId}`);
  await appendBody(client, page.id, req);
  return { id: page.id, url: page.url, lastEditedTime: page.last_edited_time };
}

/** Adds free notes (as paragraphs of up to 2000 characters, Notion's limit) and uploaded screenshots to the end of the page body. */
async function appendBody(client: NotionClient, pageId: string, req: Pick<UpdateTradeRequest, 'notes' | 'images'>) {
  const children: unknown[] = (req.notes?.trim().match(/[\s\S]{1,2000}/g) ?? []).map((content) => ({ type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content } }] } }));
  for (const img of req.images ?? []) children.push(await imageBlock(client, img));
  if (children.length) await client.request('PATCH', `/blocks/${pageId}/children`, { children });
}

/** Uploads one screenshot and returns the image block that shows it. */
export async function imageBlock(client: NotionClient, img: NonNullable<UpdateTradeRequest['images']>[number]) {
  const bytes = decodeBase64(img.base64);
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) throw new Error(`${img.filename} is empty or over 5 MB.`);
  const created = await client.request<{ id: string }>('POST', '/file_uploads', { mode: 'single_part', filename: img.filename, content_type: img.contentType });
  await client.sendFile(created.id, new Blob([bytes], { type: img.contentType }), img.filename);
  const caption = img.caption?.trim() ? [{ type: 'text', text: { content: img.caption.trim() } }] : undefined;
  return { type: 'image', image: { type: 'file_upload', file_upload: { id: created.id }, ...(caption && { caption }) } };
}

/**
 * Makes sure the Daily Log has a "Trade" relation to the trade journal (two-way: the trade gets
 * "Moments"), creating it when missing. Returns the column's property id.
 */
export async function ensureTradeRelation(client: NotionClient, dataSourceId: string, tradesDataSourceId: string): Promise<{ propertyId: string }> {
  const ds = await client.retrieveDataSource(dataSourceId);
  const props = Object.values(ds.properties) as NotionPropertySchema[];
  const hit = props.find((p) => p.type === 'relation' && /^(linked )?trades?( taken)?$/i.test(p.name));
  if (hit) return { propertyId: hit.id };
  const name = props.some((p) => p.name === 'Trade') ? 'Linked trade' : 'Trade';
  const updated = await client.request<{ properties: Record<string, NotionPropertySchema> }>('PATCH', `/data_sources/${encodeURIComponent(dataSourceId)}`, {
    properties: { [name]: { relation: { data_source_id: tradesDataSourceId, dual_property: { synced_property_name: 'Moments' } } } },
  });
  return { propertyId: updated.properties[name].id };
}

export const COLUMN_TYPES = ['number', 'rich_text', 'date', 'select', 'multi_select', 'checkbox'] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

/** Returns the column called `name` (any letter case), adding it as `type` when the database has none. */
export async function ensureColumn(client: NotionClient, dataSourceId: string, name: string, type: ColumnType, options: string[] = []): Promise<{ propertyId: string }> {
  const ds = await client.retrieveDataSource(dataSourceId);
  const hit = (Object.values(ds.properties) as NotionPropertySchema[]).find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (hit) return { propertyId: hit.id };
  const config = type === 'select' || type === 'multi_select' ? { options: options.map((o) => ({ name: o })) } : {};
  const updated = await client.request<{ properties: Record<string, NotionPropertySchema> }>('PATCH', `/data_sources/${encodeURIComponent(dataSourceId)}`, { properties: { [name]: { [type]: config } } });
  return { propertyId: updated.properties[name].id };
}

/** Deletes a tag category (a multi-select column), only while no page in the database has a tag in it: nothing logged is lost. */
export async function removeTagColumn(client: NotionClient, dataSourceId: string, propertyId: string): Promise<{ removed: true }> {
  const ds = await client.retrieveDataSource(dataSourceId);
  const prop = (Object.values(ds.properties) as NotionPropertySchema[]).find((p) => p.id === propertyId);
  if (!prop || prop.type !== 'multi_select') throw new NotionApiError(400, 'bad_request', 'Only a tag category can be removed here.');
  const used = await client.request<{ results: unknown[] }>('POST', `/data_sources/${encodeURIComponent(dataSourceId)}/query`, { page_size: 1, filter: { property: propertyId, multi_select: { is_not_empty: true } } });
  if (used.results.length) throw new NotionApiError(409, 'in_use', `Some trades have "${prop.name}" tags. Clear them first, or remove the column in Notion.`);
  await client.request('PATCH', `/data_sources/${encodeURIComponent(dataSourceId)}`, { properties: { [prop.name]: null } });
  return { removed: true };
}

/** Moves a journal page to Notion's trash (restorable there for 30 days). Only pages of `dataSourceId`, so a stray id can't trash anything else. */
export async function trashTradePage(client: NotionClient, dataSourceId: string, pageId: string): Promise<{ id: string }> {
  const page = await client.request<{ parent?: { data_source_id?: string }; in_trash?: boolean; archived?: boolean }>('GET', `/pages/${pageId}`);
  const strip = (s = '') => s.replace(/-/g, '').toLowerCase();
  if (strip(page.parent?.data_source_id) !== strip(dataSourceId)) throw new NotionApiError(400, 'bad_request', 'That page is not in this database.');
  // Already in Notion's trash (deleted there, or by an earlier try): Notion refuses to trash it again, but it's gone either way.
  if (page.in_trash || page.archived) return { id: pageId };
  await client.request('PATCH', `/pages/${pageId}`, { in_trash: true });
  return { id: pageId };
}
