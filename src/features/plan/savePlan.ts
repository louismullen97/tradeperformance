import type { PlaybookEntry, PlaybookRepository } from '../../domain/centre/playbook';
import { centreTarget } from '../../domain/centre/settings';
import type { TradeFieldValue } from '../../domain/trades/types';
import type { TradeSync, UpdateTradeRequest } from '../../domain/trades/writeback';
import { ensureColumn, sendTradeEdit } from '../../sources/http/reviewPublisher';
import { forgetImages } from '../journal/TradeImages';

export interface PlanDraft {
  setup: string;
  planTags: string[];
  entryRules: string | null;
}

/**
 * Saves a trading plan on its setup's Playbook page in Notion (a new page when the setup has none),
 * adding a "Plan tags" column the first time. Demo data saves locally only.
 */
export async function savePlan(
  draft: PlanDraft,
  existing: PlaybookEntry | null,
  { repo, sync, live }: { repo: PlaybookRepository; sync: TradeSync; live: boolean },
  images: NonNullable<UpdateTradeRequest['images']> = [],
): Promise<PlaybookEntry> {
  let source: PlaybookEntry['source'] = existing?.source ?? { kind: 'notion', datasetId: 'local', datasetName: 'Tradelens', recordId: `p${Date.now().toString(36)}` };
  if (live) {
    const target = existing?.source.datasetId ?? centreTarget('playbook');
    if (!target || target === 'local') throw new Error('Add a Playbook database to your Trading Centre in Notion, then sync, to save plans.');
    const cols = await sync.columnsOf(target, 'playbook');
    if (!cols.setup) throw new Error('Your Playbook needs a Setup column. Sync it in Settings, then try again.');
    for (const [key, name, type] of [['plan_tags', 'Plan tags', 'multi_select'], ['entry_rules', 'Entry rules', 'rich_text']] as const) {
      if (cols[key]) continue;
      cols[key] = await ensureColumn('/api/notion', target, name, type);
      await sync.addColumn(target, key, cols[key], name, 'playbook');
    }
    const byKey: Record<string, TradeFieldValue> = { setup: draft.setup, plan_tags: draft.planTags, entry_rules: draft.entryRules };
    const values = Object.fromEntries(Object.entries(byKey).map(([k, v]) => [cols[k], v]));
    const page = await sendTradeEdit('/api/notion', { dataSourceId: target, pageId: existing?.source.recordId, values, images });
    source = { kind: 'notion', datasetId: target, datasetName: existing?.source.datasetName ?? 'Playbook', recordId: page.id, recordUrl: page.url };
  }
  const base = existing ?? { strategy: null, status: null, timeframes: [], sessions: [], invalidation: null };
  // Same id shape as a sync, so the next sync updates this row instead of adding a second one.
  const saved: PlaybookEntry = { ...base, ...draft, id: existing?.id ?? `${source.kind}:${source.datasetId}:${source.recordId}`, source };
  const others = (await repo.list()).filter((e) => e.source.datasetId === source.datasetId && e.id !== saved.id);
  await repo.replaceDataset(source.datasetId, [...others, saved]);
  if (images.length) forgetImages(saved.id);
  return saved;
}
