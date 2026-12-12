import type { LocalStorageRows } from '../../domain/centre/playbook';
import { centreTarget } from '../../domain/centre/settings';
import { hasLesson, lessonsOf, type Lesson } from '../../domain/lessons/lessons';
import { createContext } from 'react';
import type { StrategyTest } from '../../domain/tests/tests';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import type { TradeSync, UpdateTradeRequest } from '../../domain/trades/writeback';
import { ensureColumn, sendTradeEdit, trashPage } from '../../sources/http/reviewPublisher';
import { forgetImages } from '../journal/TradeImages';

export interface LessonServices {
  repo: LocalStorageRows<Lesson>;
  tests: LocalStorageRows<StrategyTest>;
  sync: TradeSync;
  live: boolean;
  /** Opens Quick log, e.g. prefilled as a backtest. */
  log?: (prefill: Record<string, TradeFieldValue>) => void;
}

export type LessonDraft = Omit<Lesson, 'id' | 'source'>;

/** Lessons for any trade card (Journal, Review), without passing them through every page. */
export const LessonsContext = createContext<LessonServices | null>(null);

/** Notion multi-select names can't hold commas, and trades link to a lesson by its name. */
export const cleanTitle = (s: string) => s.replace(/,/g, '').replace(/\s+/g, ' ').trim();

type Sourced = { id: string; source: Lesson['source'] };
type Column = [key: string, name: string, type: 'select' | 'rich_text' | 'number'];

/**
 * Saves a Lab row (lesson or test) on its page in Notion (a new page when `existing` is null), adding
 * any missing columns the first time. Demo data saves locally only.
 */
export async function saveCentreRow<R extends Sourced>(
  role: 'lessons' | 'tests',
  label: string,
  row: Omit<R, 'id' | 'source'>,
  existing: R | null,
  { repo, sync, live }: { repo: LocalStorageRows<R>; sync: TradeSync; live: boolean },
  add: Column[],
  images: NonNullable<UpdateTradeRequest['images']> = [],
): Promise<R> {
  let source: Lesson['source'] = existing?.source ?? { kind: 'notion', datasetId: 'local', datasetName: 'Tradelens', recordId: `l${Date.now().toString(36)}` };
  if (live) {
    const target = existing?.source.datasetId ?? centreTarget(role);
    if (!target || target === 'local') throw new Error(`Add a ${label} database to your Trading Centre in Notion, then sync, to save ${label.toLowerCase()}.`);
    const cols = await sync.columnsOf(target, role);
    if (!cols.title) throw new Error(`Your ${label} database needs syncing first. Sync it in Settings, then try again.`);
    const byKey = row as unknown as Record<string, TradeFieldValue>;
    for (const [key, name, type] of add) {
      if (cols[key] || byKey[key] === null || byKey[key] === undefined) continue;
      cols[key] = await ensureColumn('/api/notion', target, name, type);
      await sync.addColumn(target, key, cols[key], name, role);
    }
    const values = Object.fromEntries(Object.entries(byKey).filter(([k]) => cols[k]).map(([k, v]) => [cols[k], v]));
    const page = await sendTradeEdit('/api/notion', { dataSourceId: target, pageId: existing?.source.recordId, values, images });
    source = { kind: 'notion', datasetId: target, datasetName: existing?.source.datasetName ?? label, recordId: page.id, recordUrl: page.url };
  }
  // Same id shape as a sync, so the next sync updates this row instead of adding a second one.
  const saved = { ...row, id: existing?.id ?? `${source.kind}:${source.datasetId}:${source.recordId}`, source } as R;
  const others = (await repo.list()).filter((l) => l.source.datasetId === source.datasetId && l.id !== saved.id);
  await repo.replaceDataset(source.datasetId, [...others, saved]);
  if (images.length) forgetImages(saved.id);
  return saved;
}

export const saveLesson = (draft: LessonDraft, existing: Lesson | null, services: LessonServices, images: NonNullable<UpdateTradeRequest['images']> = []) =>
  saveCentreRow<Lesson>('lessons', 'Lessons', draft, existing, services, [['stage', 'Stage', 'select'], ['setup', 'Setup', 'select'], ['rule', 'Rule', 'rich_text'], ['notes', 'Notes', 'rich_text'], ['from', 'Source', 'rich_text'], ['link', 'Link', 'rich_text']], images);

/** Moves a Lab row's page to Notion's trash, then drops it here. */
export async function deleteCentreRow<R extends Sourced>(l: R, { repo, live }: { repo: LocalStorageRows<R>; live: boolean }): Promise<void> {
  if (live && l.source.datasetId !== 'local') await trashPage('/api/notion', l.source.datasetId, l.source.recordId);
  await repo.replaceDataset(l.source.datasetId, (await repo.list()).filter((x) => x.source.datasetId === l.source.datasetId && x.id !== l.id));
}

/** Trades keep their tag. */
export const deleteLesson = (l: Lesson, services: Pick<LessonServices, 'repo' | 'live'>) => deleteCentreRow(l, services);

/** Adds a "Lessons" multi-select to the trade's journal the first time a trade there gets a lesson. */
export async function ensureLessonsColumn(t: StandardTrade, { sync, live }: Pick<LessonServices, 'sync' | 'live'>): Promise<void> {
  if (live && t.source.kind === 'notion' && !(await sync.columns(t)).lessons) {
    await sync.addColumn(t.source.datasetId, 'lessons', await ensureColumn('/api/notion', t.source.datasetId, 'Lessons', 'multi_select'), 'Lessons');
  }
}

/** Sets a trade's lessons, adding the journal's Lessons column first if needed. */
export async function setTradeLessons(t: StandardTrade, names: string[], services: Pick<LessonServices, 'sync' | 'live'>): Promise<StandardTrade> {
  await ensureLessonsColumn(t, services);
  return services.sync.edit(t, { lessons: names.length ? names : null });
}

/** A renamed lesson keeps its examples: trades tagged with the old name get the new one. */
export async function renameOnTrades(trades: StandardTrade[], from: string, to: string, services: Pick<LessonServices, 'sync' | 'live'>): Promise<void> {
  for (const t of trades.filter((x) => hasLesson(x, from))) {
    await setTradeLessons(t, lessonsOf(t).map((n) => (n.trim().toLowerCase() === from.trim().toLowerCase() ? to : n)), services);
  }
}
