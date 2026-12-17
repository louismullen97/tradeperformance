import { DAY_HEADING, pairKey, parseForecastDay, parseForecastLines, parseForecastUpdates, parsePairHeader, SETUPS_PREFIX, updateHeading, updateTime, type Forecast, type ForecastPair } from '../../src/domain/forecast/forecast';
import type { UpdateTradeRequest } from '../../src/domain/trades/writeback';
import type { NotionPropertySchema } from '../../src/sources/notion/types';
import type { NotionClient } from './client';
import { urlOf } from './images';
import { imageBlock } from './trade';

/** Checkbox on a forecast page: ticked = its share link works. */
export const PUBLISHED = 'Published';

type Image = NonNullable<UpdateTradeRequest['images']>[number];
export interface SaveForecastRequest {
  dataSourceId: string;
  date: string;
  pairs: (Omit<ForecastPair, 'charts'> & { images: Image[] })[];
  /** Notes and charts for the whole day, written above the pairs. */
  day?: { notes: string; images: Image[] };
  /** A later note in the day, written under "Update · HH:MM" at the end of the page. */
  update?: { time: string; notes: string; images: Image[] };
}
type Page = { id: string; url: string; properties: Record<string, { type: string; date?: { start: string } | null; checkbox?: boolean }> };
type Block = { id: string; type: string; has_children?: boolean } & Record<string, unknown>;

const text = (content: string, annotations: Record<string, unknown> = {}) => (content.match(/[\s\S]{1,2000}/g) ?? []).slice(0, 100).map((c) => ({ type: 'text', text: { content: c }, annotations }));

// shortcut: per-isolate cache, so a renamed Date or Name column is picked up within 5 minutes; drop it if that bites.
const colCache = new Map<string, { at: number; props: NotionPropertySchema[] }>();
async function columns(client: NotionClient, dataSourceId: string) {
  const hit = colCache.get(dataSourceId);
  const props = hit && Date.now() - hit.at < 300_000 ? hit.props : (Object.values((await client.retrieveDataSource(dataSourceId)).properties) as NotionPropertySchema[]);
  if (hit?.props !== props) colCache.set(dataSourceId, { at: Date.now(), props });
  const option = (name: string, value: string) => {
    const p = props.find((x) => x.name.toLowerCase() === name && x.type === 'select');
    return p && p.type === 'select' && p.select.options.some((o) => o.name === value) ? p.name : undefined;
  };
  return { title: props.find((p) => p.type === 'title')!.name, date: props.find((p) => p.type === 'date')?.name, type: option('type', 'Forecast'), category: option('category', 'Forecasting') };
}

/** Forecast pages are titled "Forecast" (also "Weekend Forecast") and dated. */
export async function queryForecasts(client: NotionClient, dataSourceId: string, from: string, to: string) {
  const col = await columns(client, dataSourceId);
  if (!col.date) throw new Error('Your forecast database needs a Date column.');
  const res = await client.request<{ results: Page[] }>('POST', `/data_sources/${encodeURIComponent(dataSourceId)}/query`, {
    page_size: 100,
    filter: { and: [{ property: col.date, date: { on_or_after: from } }, { property: col.date, date: { on_or_before: to } }, { property: col.title, title: { contains: 'Forecast' } }] },
  });
  return { col, pages: res.results.flatMap((p) => { const d = p.properties[col.date!]?.date?.start; return d ? [{ id: p.id, url: p.url, date: d.slice(0, 10), ...(p.properties[PUBLISHED]?.checkbox && { published: true }) }] : []; }) };
}

const plain = (b: Block) => ((b[b.type] as { rich_text?: { plain_text: string }[] })?.rich_text ?? []).map((r) => r.plain_text).join('');

/** A page's top-level blocks as lines (images as "[image] <url>\t<caption>"), up to 300 blocks. */
export async function pageLines(client: NotionClient, pageId: string, ids: string[] = []): Promise<string[]> {
  const lines: string[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 3; i++) {
    const res = await client.request<{ results: Block[]; has_more: boolean; next_cursor: string | null }>('GET', `/blocks/${pageId}/children`, undefined, { page_size: ['100'], ...(cursor ? { start_cursor: [cursor] } : {}) });
    for (const b of res.results) {
      const img = b.image as (Parameters<typeof urlOf>[0] & { caption?: { plain_text: string }[] }) | undefined;
      lines.push(img ? `[image] ${urlOf(img)}\t${(img.caption ?? []).map((c) => c.plain_text).join('')}` : plain(b));
      ids.push(b.id);
    }
    if (!res.has_more || !res.next_cursor) break;
    cursor = res.next_cursor;
  }
  return lines;
}

/** Forecast pages between two dates; with `pairs`, each page's pairs read from its body. */
export async function listForecasts(client: NotionClient, dataSourceId: string, from: string, to: string, pairs: boolean): Promise<Forecast[]> {
  const { pages } = await queryForecasts(client, dataSourceId, from, to);
  if (!pairs) return pages;
  const out: Forecast[] = [];
  for (const p of pages) {
    const lines = await pageLines(client, p.id);
    const updates = parseForecastUpdates(lines);
    out.push({ ...p, pairs: parseForecastLines(lines), day: parseForecastDay(lines), ...(updates.length && { updates }) });
  }
  return out;
}

/** The blocks for one pair, in the layout of the Forecast template ("Pair #1)" heading, screenshots, plan). */
async function pairBlocks(client: NotionClient, n: number, p: SaveForecastRequest['pairs'][number]) {
  const blocks: Record<string, unknown>[] = [{ type: 'heading_2', heading_2: { rich_text: text(`Pair #${n}) ${p.pair}${p.bias ? ` – ${p.bias}` : ''}`), color: 'purple_background' } }];
  if (p.setups.length) blocks.push({ type: 'paragraph', paragraph: { rich_text: text(`${SETUPS_PREFIX} ${p.setups.join(', ')}`) } });
  if (p.images.length) {
    blocks.push({ type: 'paragraph', paragraph: { rich_text: text('My Forecasts (Screenshots)', { bold: true }) } });
    for (const img of p.images) blocks.push(await imageBlock(client, img));
  }
  for (const line of p.plan.split('\n').filter((l) => l.trim())) blocks.push({ type: 'paragraph', paragraph: { rich_text: text(line, { italic: true }) } });
  blocks.push({ type: 'divider', divider: {} });
  return blocks;
}

/** Adds pairs to the day's Forecast page, creating the page if the day has none. Never rewrites what's there. */
export async function saveForecast(client: NotionClient, req: SaveForecastRequest): Promise<{ id: string; url: string; created: boolean }> {
  const { col, pages } = await queryForecasts(client, req.dataSourceId, req.date, req.date);
  const existing = pages[0];
  const already = existing ? parseForecastLines(await pageLines(client, existing.id)).length : 0;
  const children: Record<string, unknown>[] = [];
  if (req.day && (req.day.notes.trim() || req.day.images.length)) {
    children.push({ type: 'heading_2', heading_2: { rich_text: text(DAY_HEADING) } });
    for (const line of req.day.notes.split('\n').filter((l) => l.trim())) children.push({ type: 'paragraph', paragraph: { rich_text: text(line) } });
    for (const img of req.day.images) children.push(await imageBlock(client, img));
    children.push({ type: 'divider', divider: {} });
  }
  for (const [i, p] of req.pairs.entries()) children.push(...(await pairBlocks(client, already + i + 1, p)));
  if (req.update) {
    children.push({ type: 'heading_2', heading_2: { rich_text: text(updateHeading(req.update.time)) } });
    for (const line of req.update.notes.split('\n').filter((l) => l.trim())) children.push({ type: 'paragraph', paragraph: { rich_text: text(line) } });
    for (const img of req.update.images) children.push(await imageBlock(client, img));
    children.push({ type: 'divider', divider: {} });
  }
  let page = existing;
  if (!page) {
    const properties: Record<string, unknown> = { [col.title]: { title: text('Forecast') }, [col.date!]: { date: { start: req.date } } };
    if (col.type) properties[col.type] = { select: { name: 'Forecast' } };
    if (col.category) properties[col.category] = { select: { name: 'Forecasting' } };
    const created = await client.request<{ id: string; url: string }>('POST', '/pages', { parent: { type: 'data_source_id', data_source_id: req.dataSourceId }, properties, children: children.slice(0, 100) });
    page = { id: created.id, url: created.url, date: req.date };
    children.splice(0, 100);
  }
  for (let i = 0; i < children.length; i += 100) await client.request('PATCH', `/blocks/${page.id}/children`, { children: children.slice(i, i + 100) });
  return { id: page.id, url: page.url!, created: !existing };
}

/** The blocks of the `index`th pair (its heading up to the next pair or "The day"), if that pair is `pair`. */
export function pairRange(lines: string[], index: number, pair: string): [number, number] | null {
  const heads = lines.flatMap((l, i) => (parsePairHeader(l) ? [i] : []));
  const start = heads[index];
  if (start === undefined || parsePairHeader(lines[start])!.pair !== pairKey(pair)) return null;
  let end = start + 1;
  while (end < lines.length && !parsePairHeader(lines[end]) && !updateTime(lines[end]) && lines[end].trim().toLowerCase() !== DAY_HEADING.toLowerCase()) end++;
  return [start, end];
}

/** Deletes one saved pair from the day's Forecast page (Notion keeps it in the page's history). */
export async function removeForecastPair(client: NotionClient, req: { dataSourceId: string; date: string; index: number; pair: string }): Promise<{ removed: number }> {
  const { pages } = await queryForecasts(client, req.dataSourceId, req.date, req.date);
  if (!pages[0]) throw new Error('No forecast saved for that day.');
  const ids: string[] = [];
  const lines = await pageLines(client, pages[0].id, ids);
  const range = pairRange(lines, req.index, req.pair);
  if (!range) throw new Error('That pair changed in Notion. Reopen the forecast and try again.');
  for (const id of ids.slice(...range)) await client.request('DELETE', `/blocks/${id}`);
  return { removed: range[1] - range[0] };
}

const PLAN_SKIP = /^(grade:?|higher risk|lower risk|my forecasts \(screenshots\)|table of contents)$/i;
const isImage = (l: string) => l.startsWith('[image]');

/**
 * What an edit of a saved section rewrites, by line index: its written text (and, for a pair, its setups line),
 * plus any extra "The day" headings so the day reads as one section. Charts, labels and dividers stay.
 */
export type SectionTarget = { day: true } | { index: number; pair: string } | { update: number };
export function editableLines(lines: string[], target: SectionTarget): { head: number; drop: number[]; images: number[] } | null {
  const isDay = (l: string) => l.trim().toLowerCase() === DAY_HEADING.toLowerCase();
  if ('update' in target) {
    const head = lines.flatMap((l, i) => (updateTime(l) ? [i] : []))[target.update];
    if (head === undefined) return null;
    let end = head + 1;
    while (end < lines.length && !parsePairHeader(lines[end].trim()) && !updateTime(lines[end]) && !isDay(lines[end])) end++;
    const idx = Array.from({ length: end - head - 1 }, (_, k) => head + 1 + k);
    return { head, drop: idx.filter((i) => lines[i].trim() && !isImage(lines[i])), images: idx.filter((i) => isImage(lines[i])) };
  }
  if ('index' in target) {
    const range = pairRange(lines, target.index, target.pair);
    if (!range) return null;
    const idx = Array.from({ length: range[1] - range[0] - 1 }, (_, k) => range[0] + 1 + k);
    const keep = (l: string) => !l.trim() || isImage(l) || PLAN_SKIP.test(l.trim());
    return { head: range[0], drop: idx.filter((i) => !keep(lines[i])), images: idx.filter((i) => isImage(lines[i])) };
  }
  const head = lines.findIndex(isDay);
  if (head < 0) return null;
  const drop: number[] = [];
  const images: number[] = [];
  let inDay = false;
  lines.forEach((raw, i) => {
    if (parsePairHeader(raw.trim()) || updateTime(raw)) inDay = false;
    else if (isDay(raw)) {
      inDay = true;
      if (i !== head) drop.push(i);
    } else if (inDay && isImage(raw)) images.push(i);
    else if (inDay && raw.trim()) drop.push(i);
  });
  return { head, drop, images };
}

/** Rewrites one saved section in place: a pair's bias, setups and plan, or the day's notes; new charts are added, old ones kept. */
export async function updateForecastSection(
  client: NotionClient,
  req: { dataSourceId: string; date: string; target: SectionTarget; bias?: ForecastPair['bias']; setups?: string[]; text: string; images: Image[] },
): Promise<{ ok: true }> {
  const { pages } = await queryForecasts(client, req.dataSourceId, req.date, req.date);
  if (!pages[0]) throw new Error('No forecast saved for that day.');
  const pageId = pages[0].id;
  const ids: string[] = [];
  const lines = await pageLines(client, pageId, ids);
  const at = editableLines(lines, req.target);
  if (!at) throw new Error('That forecast changed in Notion. Reopen it and try again.');
  for (const i of at.drop) await client.request('DELETE', `/blocks/${ids[i]}`);
  const insert = async (after: string, children: Record<string, unknown>[]) =>
    children.length ? (await client.request<{ results: { id: string }[] }>('PATCH', `/blocks/${pageId}/children`, { children, after })).results.map((b) => b.id) : [];
  const paras = req.text.split('\n').filter((l) => l.trim());
  const pics = await Promise.all(req.images.map((img) => imageBlock(client, img)));
  const lastImage = at.images.length ? ids[at.images.at(-1)!] : undefined;
  if ('index' in req.target) {
    // "Pair #1) EUR/USD – Long": keep the number and the pair as written, change only the bias.
    const name = lines[at.head].trim().replace(/\s+[–-]\s+(long|short|neutral)\s*$/i, '');
    await client.request('PATCH', `/blocks/${ids[at.head]}`, { heading_2: { rich_text: text(`${name}${req.bias ? ` – ${req.bias}` : ''}`), color: 'purple_background' } });
    const top = await insert(ids[at.head], [
      ...(req.setups?.length ? [{ type: 'paragraph', paragraph: { rich_text: text(`${SETUPS_PREFIX} ${req.setups.join(', ')}`) } }] : []),
      ...(!lastImage && pics.length ? [{ type: 'paragraph', paragraph: { rich_text: text('My Forecasts (Screenshots)', { bold: true }) } }] : []),
    ]);
    const added = await insert(lastImage ?? top.at(-1) ?? ids[at.head], pics);
    await insert(added.at(-1) ?? lastImage ?? top.at(-1) ?? ids[at.head], paras.map((l) => ({ type: 'paragraph', paragraph: { rich_text: text(l, { italic: true }) } })));
  } else {
    const notes = await insert(ids[at.head], paras.map((l) => ({ type: 'paragraph', paragraph: { rich_text: text(l) } })));
    await insert(lastImage ?? notes.at(-1) ?? ids[at.head], pics);
  }
  return { ok: true };
}

/** Creates a "Daily Forecast" database on the same page as another Trading Centre database. Returns its data source id. */
export async function createForecastDatabase(client: NotionClient, nearDataSourceId: string): Promise<{ dataSourceId: string }> {
  const near = await client.retrieveDataSource(nearDataSourceId);
  const db = await client.request<{ parent: { type: string; page_id?: string } }>('GET', `/databases/${near.parent?.database_id}`);
  if (db.parent.type !== 'page_id' || !db.parent.page_id) throw new Error("Couldn't find the page your Trading Centre databases live on. Create a Daily Forecast database in Notion, share it with Tradelens, then try again.");
  const created = await client.request<{ data_sources: { id: string }[] }>('POST', '/databases', {
    parent: { type: 'page_id', page_id: db.parent.page_id },
    title: text('Daily Forecast'),
    icon: { type: 'emoji', emoji: '🔮' },
    initial_data_source: { properties: { Name: { title: {} }, Date: { date: {} } } },
  });
  return { dataSourceId: created.data_sources[0].id };
}
