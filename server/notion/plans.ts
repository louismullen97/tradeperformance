import { PLAN_KIND, type SyncPlanRequest } from '../../src/domain/review/daily';
import type { NotionDataSource, NotionPropertySchema } from '../../src/sources/notion/types';
import type { NotionClient } from './client';

export type { SyncPlanRequest };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const STATUS = { open: 'Open', kept: 'Kept', missed: 'Missed', carried: 'Carried forward' } as const;
const IMPROVED = { yes: 'Yes', partly: 'Partly', no: 'No' } as const;
const text = (s: string) => ({ rich_text: s ? [{ type: 'text', text: { content: s.slice(0, 2000) } }] : [] });

export function planProperties(ds: NotionDataSource, req: SyncPlanRequest): Record<string, unknown> {
  const props = Object.values(ds.properties) as NotionPropertySchema[];
  const find = (types: string[], names: string[]) => props.find((p) => types.includes(p.type) && names.includes(norm(p.name)));
  const out: Record<string, unknown> = {};
  const title = props.find((p) => p.type === 'title');
  if (title) out[title.name] = { title: [{ type: 'text', text: { content: req.item.text.slice(0, 2000) } }] };
  const kind = find(['select'], ['type', 'kind', 'category', 'level']);
  if (kind) out[kind.name] = { select: { name: PLAN_KIND[req.period] } };
  const date = find(['date'], ['period', 'date', 'week', 'month', 'quarter', 'for']) ?? props.find((p) => p.type === 'date');
  if (date) out[date.name] = { date: { start: req.start, end: req.end } };
  const status = find(['select', 'status'], ['status', 'result', 'outcome']);
  if (status) out[status.name] = status.type === 'status' ? { status: { name: STATUS[req.item.status] } } : { select: { name: STATUS[req.item.status] } };
  const source = find(['rich_text'], ['source', 'leak', 'tracks']);
  if (source && req.item.source) out[source.name] = { rich_text: [{ type: 'text', text: { content: req.item.source.slice(0, 2000) } }] };
  const goal = find(['select'], ['goal', 'target', 'aim']);
  if (goal && req.item.goal) out[goal.name] = { select: { name: req.item.goal === 'better_r' ? 'Better average R' : 'Fewer occurrences' } };
  // Weekly objectives: only written when the item has them, so other plan rows keep their Notion values.
  for (const [key, names] of [['notes', ['notes', 'description', 'detail']], ['area', ['area', 'mistake', 'performancearea']], ['evidence', ['evidence', 'assessment']]] as const) {
    const col = find(['rich_text'], [...names]);
    if (col && req.item[key] !== undefined) out[col.name] = text(req.item[key] ?? '');
  }
  const improved = find(['select'], ['improved', 'behaviourimproved', 'better']);
  if (improved && req.item.improved) out[improved.name] = { select: { name: IMPROVED[req.item.improved] } };
  return out;
}

export async function syncPlanPage(client: NotionClient, req: SyncPlanRequest): Promise<{ id: string; url: string }> {
  const pageId = req.item.notion?.pageId;
  if (req.archive) {
    if (!pageId) return { id: '', url: '' };
    const page = await client.request<{ id: string; url: string }>('PATCH', `/pages/${pageId}`, { in_trash: true });
    return { id: page.id, url: page.url };
  }
  const ds = await client.retrieveDataSource(req.dataSourceId);
  const properties = planProperties(ds, req);
  if (pageId) {
    const page = await client.request<{ id: string; url: string }>('PATCH', `/pages/${pageId}`, { properties });
    return { id: page.id, url: page.url };
  }
  const page = await client.request<{ id: string; url: string }>('POST', '/pages', {
    parent: { type: 'data_source_id', data_source_id: ds.id },
    properties,
  });
  return { id: page.id, url: page.url };
}
