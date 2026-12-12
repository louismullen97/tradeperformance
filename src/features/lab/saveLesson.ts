import type { LocalStorageRows } from '../../domain/centre/playbook';
import { centreTarget } from '../../domain/centre/settings';
import { hasLesson, lessonsOf, type Lesson } from '../../domain/lessons/lessons';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import type { TradeSync, UpdateTradeRequest } from '../../domain/trades/writeback';
import { ensureColumn, sendTradeEdit, trashPage } from '../../sources/http/reviewPublisher';
import { forgetImages } from '../journal/TradeImages';

export interface LessonServices {
  repo: LocalStorageRows<Lesson>;
  sync: TradeSync;
  live: boolean;
}

export type LessonDraft = Omit<Lesson, 'id' | 'source'>;

/** Notion multi-select names can't hold commas, and trades link to a lesson by its name. */
export const cleanTitle = (s: string) => s.replace(/,/g, '').replace(/\s+/g, ' ').trim();

/**
 * Saves a lesson on its Lessons page in Notion (a new page when `existing` is null), adding any
 * missing Stage, Rule and Notes columns the first time. Demo data saves locally only.
 */
export async function saveLesson(draft: LessonDraft, existing: Lesson | null, { repo, sync, live }: LessonServices, images: NonNullable<UpdateTradeRequest['images']> = []): Promise<Lesson> {
  let source: Lesson['source'] = existing?.source ?? { kind: 'notion', datasetId: 'local', datasetName: 'Tradelens', recordId: `l${Date.now().toString(36)}` };
  if (live) {
    const target = existing?.source.datasetId ?? centreTarget('lessons');
    if (!target || target === 'local') throw new Error('Add a Lessons database to your Trading Centre in Notion, then sync, to save lessons.');
    const cols = await sync.columnsOf(target, 'lessons');
    if (!cols.title) throw new Error('Your Lessons database needs syncing first. Sync it in Settings, then try again.');
    const byKey: Record<string, TradeFieldValue> = { title: draft.title, stage: draft.stage, setup: draft.setup, rule: draft.rule, from: draft.from, link: draft.link, notes: draft.notes };
    const add: [string, string, 'select' | 'rich_text'][] = [['stage', 'Stage', 'select'], ['setup', 'Setup', 'select'], ['rule', 'Rule', 'rich_text'], ['notes', 'Notes', 'rich_text'], ['from', 'Source', 'rich_text'], ['link', 'Link', 'rich_text']];
    for (const [key, name, type] of add) {
      if (cols[key] || byKey[key] === null) continue;
      cols[key] = await ensureColumn('/api/notion', target, name, type);
      await sync.addColumn(target, key, cols[key], name, 'lessons');
    }
    const values = Object.fromEntries(Object.entries(byKey).filter(([k]) => cols[k]).map(([k, v]) => [cols[k], v]));
    const page = await sendTradeEdit('/api/notion', { dataSourceId: target, pageId: existing?.source.recordId, values, images });
    source = { kind: 'notion', datasetId: target, datasetName: existing?.source.datasetName ?? 'Lessons', recordId: page.id, recordUrl: page.url };
  }
  // Same id shape as a sync, so the next sync updates this row instead of adding a second one.
  const saved: Lesson = { ...draft, id: existing?.id ?? `${source.kind}:${source.datasetId}:${source.recordId}`, source };
  const others = (await repo.list()).filter((l) => l.source.datasetId === source.datasetId && l.id !== saved.id);
  await repo.replaceDataset(source.datasetId, [...others, saved]);
  if (images.length) forgetImages(saved.id);
  return saved;
}

/** Moves a lesson's page to Notion's trash, then drops it here. Trades keep their tag. */
export async function deleteLesson(l: Lesson, { repo, live }: Pick<LessonServices, 'repo' | 'live'>): Promise<void> {
  if (live && l.source.datasetId !== 'local') await trashPage('/api/notion', l.source.datasetId, l.source.recordId);
  await repo.replaceDataset(l.source.datasetId, (await repo.list()).filter((x) => x.source.datasetId === l.source.datasetId && x.id !== l.id));
}

/** Sets a trade's lessons, adding a "Lessons" multi-select to its journal the first time. */
export async function setTradeLessons(t: StandardTrade, names: string[], { sync, live }: Pick<LessonServices, 'sync' | 'live'>): Promise<StandardTrade> {
  if (live && t.source.kind === 'notion' && !(await sync.columns(t)).lessons) {
    await sync.addColumn(t.source.datasetId, 'lessons', await ensureColumn('/api/notion', t.source.datasetId, 'Lessons', 'multi_select'), 'Lessons');
  }
  return sync.edit(t, { lessons: names.length ? names : null });
}

/** A renamed lesson keeps its examples: trades tagged with the old name get the new one. */
export async function renameOnTrades(trades: StandardTrade[], from: string, to: string, services: Pick<LessonServices, 'sync' | 'live'>): Promise<void> {
  for (const t of trades.filter((x) => hasLesson(x, from))) {
    await setTradeLessons(t, lessonsOf(t).map((n) => (n.trim().toLowerCase() === from.trim().toLowerCase() ? to : n)), services);
  }
}
