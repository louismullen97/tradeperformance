import { parseForecastDay, parseForecastLines, parseForecastUpdates, type Forecast } from '../../src/domain/forecast/forecast';
import { equal, sessionSecret, sign } from '../platform/auth';
import type { AppEnv } from '../platform/env';
import type { NotionClient } from './client';
import { pageLines, PUBLISHED, queryForecasts } from './forecast';
import { ensureColumn } from './trade';

/**
 * Publishing a forecast, like Notion's "Publish to web": the link is /f/<page id>.<signature>,
 * so only Tradelens can make one, and it works only while the page's Published box is ticked.
 * The page is read live from Notion each time, so later edits show up.
 */
const signature = (id: string, env: AppEnv) => sign(`forecast:${id}`, sessionSecret(env));

/** Ticks (or unticks) Published on the day's forecast page; returns the share path while it's on. */
export async function shareForecast(client: NotionClient, env: AppEnv, req: { dataSourceId: string; date: string; on: boolean }): Promise<{ path?: string }> {
  const page = (await queryForecasts(client, req.dataSourceId, req.date, req.date)).pages[0];
  if (!page) throw new Error('Save the forecast first, then publish it.');
  await ensureColumn(client, req.dataSourceId, PUBLISHED, 'checkbox');
  await client.request('PATCH', `/pages/${page.id}`, { properties: { [PUBLISHED]: { checkbox: req.on } } });
  const id = page.id.replace(/-/g, '');
  return req.on ? { path: `/f/${id}.${await signature(id, env)}` } : {};
}

type SharedPage = { archived?: boolean; in_trash?: boolean; properties: Record<string, { type: string; checkbox?: boolean; date?: { start: string } | null }> };

/** The published forecast (pairs, notes, charts) and nothing else, or null for a bad, unpublished or deleted link. */
export async function sharedForecast(client: NotionClient, env: AppEnv, id: string, sig: string): Promise<Pick<Forecast, 'date' | 'pairs' | 'day' | 'updates'> | null> {
  if (!equal(sig, await signature(id, env))) return null;
  const page = await client.request<SharedPage>('GET', `/pages/${id}`).catch(() => null);
  if (!page || page.archived || page.in_trash || page.properties[PUBLISHED]?.checkbox !== true) return null;
  const date = Object.values(page.properties).find((p) => p.type === 'date')?.date?.start?.slice(0, 10) ?? '';
  const lines = await pageLines(client, id);
  return { date, pairs: parseForecastLines(lines), day: parseForecastDay(lines), updates: parseForecastUpdates(lines) };
}
