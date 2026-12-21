import { json } from '../platform/env';
import { NotionApiConnector } from './apiConnector';
import { createAsrPage, type CreateAsrRequest } from './asr';
import { NotionApiError, NotionClient } from './client';
import { upsertDailyPage, type SyncDailyRequest } from './daily';
import { syncPlanPage, type SyncPlanRequest } from './plans';
import { COLUMN_TYPES, ensureColumn, ensureTradeRelation, removeTagColumn, trashTradePage, updateTradePage, type ColumnType, type UpdateTradeRequest } from './trade';
import { pageImages } from './images';
import { createLabDatabase } from './lab';
import { createForecastDatabase, listForecasts, removeForecastPair, saveForecast, updateForecastSection, type SaveForecastRequest } from './forecast';

/**
 * `/api/notion/*` routes, written against the web-standard Request/Response so
 * the same code runs in the Vite dev server and on Cloudflare Pages Functions.
 *
 *   GET /status                      → { mode: 'live' | 'unconfigured' | 'error', workspace?, error? }
 *   GET /data-sources                → SourceDataset[]
 *   GET /data-sources/:id/schema     → SourceSchema
 *   GET /data-sources/:id/records    → SourceRecord[]
 *   GET /data-sources/:id/count      → { count }
 *   GET /pages/:id/images            → TradeImage[]  (a trade's screenshots, with fresh links)
 *   POST /reviews                    → { id, url }  (creates an ASR page; needs Insert content)
 *   POST /trades                     → { id, url, lastEditedTime }  (updates a trade's columns, or logs a new trade without pageId; 409 if changed in Notion since sync)
 *   POST /plans                      → { id, url }  (creates/updates/archives a Plans item)
 *   POST /daily                      → { id, url, created }  (creates/updates a Daily ASR page; needs Insert + Update content)
 */

export interface NotionApiConfig {
  /** Server-side secret. Never sent to the browser. */
  token: string | undefined;
}

let cached: { token: string; client: NotionClient; connector: NotionApiConnector } | null = null;

function connectorFor(token: string) {
  if (cached?.token !== token) {
    const client = new NotionClient({ token });
    cached = { token, client, connector: new NotionApiConnector(client) };
  }
  return cached;
}


export function describeError(e: unknown): { status: number; code: string; message: string } {
  if (e instanceof NotionApiError) {
    if (e.code === 'conflict') return { status: 409, code: 'conflict', message: e.message };
    if (e.status === 401)
      return { status: 401, code: 'unauthorized', message: 'Notion rejected the API token. Check NOTION_TOKEN or create a new token.' };
    if (e.code === 'object_not_found')
      return {
        status: 404,
        code: 'not_shared',
        message: 'This database is not shared with the Tradelens connection. Add it under Content access in the Notion Developer portal.',
      };
    if (e.code === 'restricted_resource' && /insert|update|capabilit/i.test(e.message))
      return {
        status: 403,
        code: 'no_write_access',
        message: 'The Tradelens connection can only read. In the Notion Developer portal, open the connection → Capabilities → enable "Insert content", then try again.',
      };
    if (e.code === 'restricted_resource' || e.status === 403)
      return { status: 403, code: 'forbidden', message: `Notion refused access: ${e.message}` };
    if (e.status === 429 || e.status === 529)
      return { status: 503, code: 'rate_limited', message: 'Notion is rate limiting requests. Try again in a minute.' };
    return { status: 502, code: e.code, message: `Notion error: ${e.message}` };
  }
  return { status: 500, code: 'internal', message: e instanceof Error ? e.message : 'Unexpected error' };
}

const ROUTE = /^\/data-sources\/([0-9a-fA-F-]{32,36})\/(schema|records|count)$/;

const MAX_BODY = 20 * 1024 * 1024;

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Error('Request body too large.');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Invalid JSON body.');
  }
}

function isAsrRequest(b: unknown): b is CreateAsrRequest {
  const r = b as CreateAsrRequest;
  return !!r && typeof r.dataSourceId === 'string' && /^[0-9a-fA-F-]{32,36}$/.test(r.dataSourceId) && !!r.document && Array.isArray(r.document.blocks) && Array.isArray(r.images);
}

function isPlanRequest(b: unknown): b is SyncPlanRequest {
  const r = b as SyncPlanRequest;
  const pageId = r?.item?.notion?.pageId;
  return (
    !!r &&
    typeof r.dataSourceId === 'string' &&
    /^[0-9a-fA-F-]{32,36}$/.test(r.dataSourceId) &&
    typeof r.item?.text === 'string' &&
    ['week', 'month', 'quarter'].includes(r.period) &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.start) &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.end) &&
    (pageId === undefined || /^[0-9a-fA-F-]{32,36}$/.test(pageId))
  );
}

const NOTION_ID = /^[0-9a-fA-F-]{32,36}$/;
const isValue = (v: unknown) => v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) || (Array.isArray(v) && v.length <= 100 && v.every((x) => typeof x === 'string'));

const isImages = (a: unknown) =>
  Array.isArray(a) &&
  a.length <= 6 &&
  a.every((i) => typeof i?.base64 === 'string' && /^image\/(png|jpeg|gif|webp)$/.test(i.contentType) && typeof i.filename === 'string' && /^[\w .-]{1,80}$/.test(i.filename) && (i.caption === undefined || (typeof i.caption === 'string' && i.caption.length <= 2000)));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isForecastRequest(b: unknown): b is SaveForecastRequest {
  const r = b as SaveForecastRequest;
  return (
    !!r && NOTION_ID.test(r.dataSourceId ?? '') && DAY.test(r.date ?? '') &&
    Array.isArray(r.pairs) && (r.pairs.length > 0 || !!r.day || !!r.update) && r.pairs.length <= 20 &&
    (r.day === undefined || (typeof r.day?.notes === 'string' && r.day.notes.length <= 20000 && isImages(r.day.images))) &&
    (r.update === undefined || (/^\d{1,2}:\d{2}$/.test(r.update?.time ?? '') && typeof r.update.notes === 'string' && r.update.notes.length <= 20000 && isImages(r.update.images))) &&
    r.pairs.every((p) =>
      typeof p?.pair === 'string' && /^[A-Za-z0-9/ ]{3,12}$/.test(p.pair) &&
      (p.bias === null || ['Long', 'Short', 'Neutral'].includes(p.bias)) &&
      Array.isArray(p.setups) && p.setups.length <= 20 && p.setups.every((x) => typeof x === 'string' && x.length <= 80) &&
      typeof p.plan === 'string' && p.plan.length <= 20000 && isImages(p.images))
  );
}

function isTradeRequest(b: unknown): b is UpdateTradeRequest {
  const r = b as UpdateTradeRequest;
  if (!r || !NOTION_ID.test(r.dataSourceId ?? '') || (r.pageId !== undefined && !NOTION_ID.test(r.pageId)) || !r.values || typeof r.values !== 'object') return false;
  const entries = Object.entries(r.values);
  return (r.images === undefined || isImages(r.images)) && (r.notes === undefined || (typeof r.notes === 'string' && r.notes.length <= 20000)) && (entries.length > 0 || (!!r.pageId && !!(r.images?.length || r.notes?.trim()))) && entries.length <= 40 && entries.every(([k, v]) => k.length <= 100 && isValue(v)) && (r.expectedLastEdited === undefined || !Number.isNaN(Date.parse(r.expectedLastEdited)));
}

function isDailyRequest(b: unknown): b is SyncDailyRequest {
  const r = b as SyncDailyRequest;
  return !!r && typeof r.dataSourceId === 'string' && /^[0-9a-fA-F-]{32,36}$/.test(r.dataSourceId) && !!r.entry && /^\d{4}-\d{2}-\d{2}$/.test(r.entry.date) && Array.isArray(r.entry.wins);
}

/** `path` is relative to /api/notion, e.g. `/data-sources`. */
export async function handleNotionApi(request: Request, path: string, config: NotionApiConfig): Promise<Response> {
  path = path.replace(/\/+$/, '') || '/';
  const isWrite = request.method === 'POST' && ['/reviews', '/daily', '/plans', '/trades', '/relations', '/columns', '/columns/remove', '/forecasts', '/forecast-pair/remove', '/forecast-section', '/forecast-database', '/trash', '/lab-project'].includes(path);
  if (request.method !== 'GET' && !isWrite) return json(405, { error: { code: 'method_not_allowed', message: 'Method not allowed' } });

  if (!config.token) {
    if (path === '/status') return json(200, { mode: 'unconfigured' });
    return json(503, { error: { code: 'unconfigured', message: 'NOTION_TOKEN is not set on the server.' } });
  }
  const { connector, client } = connectorFor(config.token);

  try {
    if (isWrite) {
      const body = await readJson(request);
      if (path === '/trades') {
        if (!isTradeRequest(body)) return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, pageId?, values, expectedLastEdited? }.' } });
        return json(200, await updateTradePage(client, body));
      }
      if (path === '/trash') {
        const r = body as { dataSourceId?: string; pageId?: string } | null;
        if (!NOTION_ID.test(r?.dataSourceId ?? '') || !NOTION_ID.test(r?.pageId ?? '')) return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, pageId }.' } });
        return json(200, await trashTradePage(client, r!.dataSourceId!, r!.pageId!));
      }
      if (path === '/forecasts') {
        if (!isForecastRequest(body)) return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, date, pairs }.' } });
        return json(200, await saveForecast(client, body));
      }
      if (path === '/forecast-pair/remove') {
        const r = body as { dataSourceId?: string; date?: string; index?: number; pair?: string } | null;
        if (!NOTION_ID.test(r?.dataSourceId ?? '') || !DAY.test(r?.date ?? '') || !Number.isInteger(r?.index) || r!.index! < 0 || typeof r?.pair !== 'string' || r.pair.length > 20)
          return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, date, index, pair }.' } });
        return json(200, await removeForecastPair(client, r as { dataSourceId: string; date: string; index: number; pair: string }));
      }
      if (path === '/forecast-section') {
        const r = body as Parameters<typeof updateForecastSection>[1] | null;
        const t = r?.target as { day?: boolean; index?: number; pair?: string; update?: number } | undefined;
        const okTarget = t?.day === true || (Number.isInteger(t?.update) && t!.update! >= 0) || (Number.isInteger(t?.index) && t!.index! >= 0 && typeof t?.pair === 'string' && t.pair.length <= 20);
        if (!r || !NOTION_ID.test(r.dataSourceId ?? '') || !DAY.test(r.date ?? '') || !okTarget || typeof r.text !== 'string' || r.text.length > 20000 || !isImages(r.images) ||
          (r.bias != null && !['Long', 'Short', 'Neutral'].includes(r.bias)) || (r.setups !== undefined && !(Array.isArray(r.setups) && r.setups.length <= 20 && r.setups.every((x) => typeof x === 'string' && x.length <= 80))))
          return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, date, target, text, images }.' } });
        return json(200, await updateForecastSection(client, r));
      }
      if (path === '/forecast-database') {
        const id = (body as { nearDataSourceId?: string } | null)?.nearDataSourceId ?? '';
        if (!NOTION_ID.test(id)) return json(400, { error: { code: 'bad_request', message: 'Expected { nearDataSourceId }.' } });
        return json(200, await createForecastDatabase(client, id));
      }
      if (path === '/lab-project') {
        const r = body as { journalDataSourceId?: string; name?: string } | null;
        // Any plain text name (e.g. "Price breaks 50% back in"), up to 60 characters, no control characters.
        if (!NOTION_ID.test(r?.journalDataSourceId ?? '') || typeof r?.name !== 'string' || !/^[^\u0000-\u001f]{1,60}$/.test(r.name.trim()))
          return json(400, { error: { code: 'bad_request', message: 'Give the project a name of up to 60 characters.' } });
        return json(200, await createLabDatabase(client, { journalDataSourceId: r!.journalDataSourceId!, name: r!.name.trim() }));
      }
      if (path === '/columns') {
        const r = body as { dataSourceId?: string; name?: string; type?: ColumnType; options?: string[] } | null;
        const ok =
          NOTION_ID.test(r?.dataSourceId ?? '') &&
          typeof r?.name === 'string' && /^[\w %&/().-]{1,60}$/.test(r.name) &&
          COLUMN_TYPES.includes(r.type as ColumnType) &&
          (r.options === undefined || (Array.isArray(r.options) && r.options.length <= 20 && r.options.every((o) => typeof o === 'string' && o.length <= 50 && !o.includes(','))));
        if (!ok) return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, name, type, options? }.' } });
        return json(200, await ensureColumn(client, r!.dataSourceId!, r!.name!, r!.type!, r!.options));
      }
      if (path === '/columns/remove') {
        const r = body as { dataSourceId?: string; propertyId?: string } | null;
        if (!NOTION_ID.test(r?.dataSourceId ?? '') || typeof r?.propertyId !== 'string' || !r.propertyId || r.propertyId.length > 100) return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, propertyId }.' } });
        return json(200, await removeTagColumn(client, r.dataSourceId!, r.propertyId));
      }
      if (path === '/relations') {
        const r = body as { dataSourceId?: string; tradesDataSourceId?: string } | null;
        if (!NOTION_ID.test(r?.dataSourceId ?? '') || !NOTION_ID.test(r?.tradesDataSourceId ?? '')) return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, tradesDataSourceId }.' } });
        return json(200, await ensureTradeRelation(client, r!.dataSourceId!, r!.tradesDataSourceId!));
      }
      if (path === '/plans') {
        if (!isPlanRequest(body)) return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, item, period, start, end }.' } });
        return json(200, await syncPlanPage(client, body));
      }
      if (path === '/daily') {
        if (!isDailyRequest(body)) return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, entry }.' } });
        return json(200, await upsertDailyPage(client, body));
      }
      if (!isAsrRequest(body)) return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, document, images }.' } });
      return json(201, await createAsrPage(client, body));
    }
    if (path === '/status') {
      return json(200, { mode: 'live', workspace: await connector.workspaceName() });
    }
    if (path === '/data-sources') return json(200, await connector.listDatasets());
    if (path === '/forecasts') {
      const q = new URL(request.url).searchParams;
      const [id, from, to] = [q.get('dataSourceId') ?? '', q.get('from') ?? '', q.get('to') ?? ''];
      if (!NOTION_ID.test(id) || !DAY.test(from) || !DAY.test(to)) return json(400, { error: { code: 'bad_request', message: 'Expected ?dataSourceId&from&to.' } });
      return json(200, await listForecasts(client, id, from, to, q.get('pairs') === '1'));
    }

    const img = /^\/pages\/([0-9a-fA-F-]{32,36})\/images$/.exec(path);
    if (img) return json(200, await pageImages(client, img[1]));

    const m = ROUTE.exec(path);
    if (m) {
      const [, id, action] = m;
      if (action === 'schema') return json(200, await connector.getSchema(id));
      if (action === 'records') return json(200, await connector.fetchRecords(id));
      return json(200, { count: await connector.countRecords(id) });
    }
    return json(404, { error: { code: 'not_found', message: `No route ${path}` } });
  } catch (e) {
    let err = describeError(e);
    if (isWrite && err.code === 'forbidden')
      err = {
        status: 403,
        code: 'no_write_access',
        message: 'Notion refused to save the page. In the Notion Developer portal, open the Tradelens connection → Capabilities → enable "Insert content" and "Update content", then try again.',
      };
    if (path === '/status') return json(200, { mode: 'error', error: { code: err.code, message: err.message } });
    return json(err.status, { error: { code: err.code, message: err.message } });
  }
}
