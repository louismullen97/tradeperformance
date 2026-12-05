import { equityWidget, missedWidget, monthWidget, type WidgetData } from '../../src/domain/embed/widgets';
import { TRADE_FIELDS } from '../../src/domain/fields/registry';
import { buildImportBatch } from '../../src/domain/import/importService';
import { reconcileMapping } from '../../src/domain/mapping/reconcile';
import type { MappingConfig } from '../../src/domain/mapping/types';
import type { SourceDataset } from '../../src/domain/source/types';
import type { StandardTrade } from '../../src/domain/trades/types';
import { validateRecords } from '../../src/domain/validation/validate';
import { NotionApiConnector } from '../notion/apiConnector';
import { NotionClient } from '../notion/client';
import { json, type AppEnv } from '../platform/env';

/**
 * Notion embeds. The app saves which journal(s) to read and how they map
 * (POST /api/embed-config); the public widget endpoint reads the journal
 * straight from Notion with that mapping, so widgets stay current even when
 * Tradelens isn't open. Results are cached for a few minutes.
 */

export interface EmbedSource {
  dataset: SourceDataset;
  config: MappingConfig;
}

const SOURCES_KEY = 'embed-sources';
const TRADES_KEY = 'embed-trades';
const FRESH_MS = 5 * 60 * 1000;

function sameToken(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isSources(b: unknown): b is { sources: EmbedSource[] } {
  const s = (b as { sources?: EmbedSource[] })?.sources;
  return Array.isArray(s) && s.length <= 10 && s.every((x) => typeof x?.dataset?.id === 'string' && /^[0-9a-fA-F-]{32,36}$/.test(x.dataset.id) && !!x.config?.entries);
}

/** POST /api/embed-config — which journals the widgets read. Behind the login. */
export async function saveEmbedConfig(request: Request, env: AppEnv): Promise<Response> {
  const body = await request.json().catch(() => null);
  if (!isSources(body)) return json(400, { error: { code: 'bad_request', message: 'Expected { sources: [{ dataset, config }] }.' } });
  await env.store.put(SOURCES_KEY, JSON.stringify({ sources: body.sources, updatedAt: new Date().toISOString() }));
  await env.store.put(TRADES_KEY, ''); // force a refresh with the new mapping
  return json(200, { saved: body.sources.length });
}

/** GET /api/embed-info — the embed secret, so the app can show the links. Behind the login. */
export function embedInfo(env: AppEnv): Response {
  return json(200, { enabled: !!env.EMBED_TOKEN, token: env.EMBED_TOKEN ?? null });
}

async function loadTrades(env: AppEnv): Promise<{ trades: StandardTrade[]; fetchedAt: string } | null> {
  const cached = await env.store.get(TRADES_KEY);
  if (cached) {
    const c = JSON.parse(cached) as { trades: StandardTrade[]; fetchedAt: string };
    if (Date.now() - Date.parse(c.fetchedAt) < FRESH_MS) return c;
  }
  const rawSources = await env.store.get(SOURCES_KEY);
  if (!rawSources || !env.NOTION_TOKEN) return cached ? (JSON.parse(cached) as { trades: StandardTrade[]; fetchedAt: string }) : null;
  const { sources } = JSON.parse(rawSources) as { sources: EmbedSource[] };
  const connector = new NotionApiConnector(new NotionClient({ token: env.NOTION_TOKEN }));
  const trades: StandardTrade[] = [];
  for (const { dataset, config } of sources) {
    const schema = await connector.getSchema(dataset.id);
    const records = await connector.fetchRecords(dataset.id);
    const mapping = reconcileMapping(config, schema, TRADE_FIELDS).config;
    const report = validateRecords(records, schema.properties, mapping, TRADE_FIELDS);
    for (const t of buildImportBatch(report, {}, dataset, mapping, TRADE_FIELDS).trades) {
      trades.push({ ...t, source: { ...t.source, originalValues: {} } });
    }
  }
  const fresh = { trades, fetchedAt: new Date().toISOString() };
  await env.store.put(TRADES_KEY, JSON.stringify(fresh));
  return fresh;
}

const YM = /^\d{4}-\d{2}$/;

/** GET /api/embed/:widget?t=TOKEN — public, but only with the secret token. */
export async function serveWidget(request: Request, widget: string, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  const token = url.searchParams.get('t') ?? '';
  if (!env.EMBED_TOKEN || !sameToken(token, env.EMBED_TOKEN)) return json(404, { error: { code: 'not_found', message: 'Unknown embed.' } });
  const loaded = await loadTrades(env).catch((e: unknown) => {
    throw new Error(`Couldn't read your journal from Notion: ${e instanceof Error ? e.message : 'unknown error'}`);
  });
  if (!loaded) return json(409, { error: { code: 'not_configured', message: 'Open Tradelens once and sync your Trading Centre — then this widget will fill in.' } });

  const today = new Date().toISOString().slice(0, 10);
  let data: WidgetData;
  if (widget === 'month') {
    const m = url.searchParams.get('m');
    data = monthWidget(loaded.trades, m && YM.test(m) ? m : today.slice(0, 7));
  } else if (widget === 'equity') {
    const metric = url.searchParams.get('metric') === 'pct' ? 'pct' : 'r';
    const range = url.searchParams.get('range');
    const from = range === 'ytd' ? `${today.slice(0, 4)}-01-01` : range === '90d' ? new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10) : undefined;
    data = equityWidget(loaded.trades, { metric, from, label: range === 'ytd' ? 'Year to date' : range === '90d' ? 'Last 90 days' : 'All time' });
  } else if (widget === 'missed') {
    data = missedWidget(loaded.trades, today);
  } else {
    return json(404, { error: { code: 'not_found', message: 'Unknown widget.' } });
  }
  return json(200, { ...data, updatedAt: loaded.fetchedAt }, { 'Cache-Control': 'public, max-age=60' });
}
