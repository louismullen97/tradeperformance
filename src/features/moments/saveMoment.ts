import type { LocalStorageRows } from '../../domain/centre/playbook';
import { centreTarget } from '../../domain/centre/settings';
import type { Moment } from '../../domain/moments/moments';
import type { TradeFieldValue } from '../../domain/trades/types';
import type { TradeSync, UpdateTradeRequest } from '../../domain/trades/writeback';
import { ensureTradeRelation, sendTradeEdit, trashPage } from '../../sources/http/reviewPublisher';
import { forgetImages } from '../journal/TradeImages';

export interface MomentServices {
  repo: LocalStorageRows<Moment>;
  sync: TradeSync;
  live: boolean;
}

/**
 * Saves a Moment to its Daily Log page in Notion (new page when `existing` is null), then locally.
 * Demo data saves locally only.
 */
export async function saveMoment(
  draft: Omit<Moment, 'id' | 'source'>,
  existing: Moment | null,
  { repo, sync, live }: MomentServices,
  images: NonNullable<UpdateTradeRequest['images']> = [],
): Promise<Moment> {
  let source: Moment['source'] = existing?.source ?? { kind: 'notion', datasetId: 'local', datasetName: 'Tradelens', recordId: `m${Date.now().toString(36)}` };
  if (live) {
    const target = existing?.source.datasetId ?? centreTarget('moments');
    if (!target || target === 'local') throw new Error('Add a Daily Log database to your Trading Centre in Notion, then sync, to save Moments.');
    const cols = await sync.columnsOf(target, 'moments');
    if (!cols.logged_at || !cols.moment_type) throw new Error('Your Daily Log needs a date column and a Type column. Sync it in Settings, then try again.');
    const tradesDs = centreTarget('trades');
    // The Daily Log has no Trade column yet: add one, so the link lives in Notion too.
    if (draft.tradeId && !cols.trade && tradesDs) cols.trade = await ensureTradeRelation('/api/notion', target, tradesDs);
    const byKey: Record<string, TradeFieldValue> = {
      logged_at: draft.loggedAt,
      moment_type: draft.type,
      title: draft.title ?? `${draft.type}${draft.pair ? ` · ${draft.pair}` : ''}${draft.setup ? ` · ${draft.setup}` : ''}`,
      currency_pair: draft.pair,
      setup: draft.setup,
      emotions: draft.emotions,
      thoughts: draft.thoughts,
      acting_on_it: draft.actingOnIt,
      profitable_response: draft.profitableResponse,
      outcome: draft.outcome,
      outcome_r: draft.outcomeR,
      updates: draft.updates,
      trade: draft.tradeId,
    };
    const values = Object.fromEntries(Object.entries(byKey).filter(([k]) => cols[k]).map(([k, v]) => [cols[k], v]));
    const page = await sendTradeEdit('/api/notion', { dataSourceId: target, pageId: existing?.source.recordId, values, images });
    source = { kind: 'notion', datasetId: target, datasetName: existing?.source.datasetName ?? 'Daily Log', recordId: page.id, recordUrl: page.url };
  }
  // Same id shape as a sync, so the next sync updates this row instead of adding a second one.
  const saved: Moment = { ...draft, id: existing?.id ?? `${source.kind}:${source.datasetId}:${source.recordId}`, source };
  const others = (await repo.list()).filter((m) => m.source.datasetId === source.datasetId && m.id !== saved.id);
  await repo.replaceDataset(source.datasetId, [...others, saved]);
  if (images.length) forgetImages(saved.id);
  return saved;
}

/** Moves a Moment's Daily Log page to Notion's trash, then drops it here. Demo and unsynced Moments are local only. */
export async function deleteMoment(m: Moment, { repo, live }: Pick<MomentServices, 'repo' | 'live'>): Promise<void> {
  if (live && m.source.datasetId !== 'local') await trashPage('/api/notion', m.source.datasetId, m.source.recordId);
  await repo.replaceDataset(m.source.datasetId, (await repo.list()).filter((x) => x.source.datasetId === m.source.datasetId && x.id !== m.id));
}
