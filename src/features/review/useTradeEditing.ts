import { TAG_FIELDS } from '../../domain/tags/tags';
import { useEffect, useState } from 'react';
import { statusChange } from '../../domain/review/tradeReview';
import type { DataSourceConnector } from '../../domain/source/types';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import type { SyncState, TradeSync } from '../../domain/trades/writeback';

import { ensureColumn } from '../../sources/http/reviewPublisher';
import { uniqueNoCase } from '../../domain/text/uniqueNoCase';
import { offerUndo } from '../../ui/UndoToast';

/** Columns the trade page adds to a Notion journal the first time they're used. */
const ADDABLE: Record<string, string> = { during_psychology_tags: 'During-trade psychology', management_tags: 'Management tags', additional_tags: 'Additional tags' };
export const CARD_FIELDS = [...TAG_FIELDS, 'during_psychology_tags', 'management_tags', 'additional_tags', 'technical_tags', 'psychology_tags', 'behaviour_tags', 'technical_review_tags', 'psychology_review_tags'];

export interface TradeEditing {
  /** Known tags per field key (journal options plus tags already used). */
  options: Record<string, string[]>;
  /** Field keys the journal has a column for; null = edit everything locally. */
  fields: Set<string> | null;
  syncState: (t: StandardTrade) => SyncState | 'synced';
  /** `columns`: values for unmapped columns by column id (the journal's own tag categories). */
  onEdit: (t: StandardTrade, changes: Record<string, TradeFieldValue>, columns?: Record<string, TradeFieldValue>) => void;
  /** The same kind of change on many trades, with one Undo that puts every one back. */
  onEditAll: (trades: StandardTrade[], changes: (t: StandardTrade) => Record<string, TradeFieldValue>, label: string) => void;
  onRetry: () => void;
  onOverwrite: (t: StandardTrade) => void;
}

/**
 * Everything a page needs to assess trades in place: tag options, which columns
 * exist, and an edit that saves locally, queues the Notion write and keeps
 * Review Status in step. Shared by the Journal, Daily and Weekly reviews.
 */
export function useTradeEditing(
  all: StandardTrade[] | null,
  setAll: (fn: (prev: StandardTrade[] | null) => StandardTrade[] | null) => void,
  ctx: { sync: TradeSync; connector: DataSourceConnector; live: boolean },
): TradeEditing {
  const { sync, connector, live } = ctx;
  const [, setSyncVersion] = useState(0);
  useEffect(() => sync.subscribe(() => setSyncVersion((v) => v + 1)), [sync]);
  const [meta, setMeta] = useState<{ options: Record<string, string[]>; fields: Set<string> | null; percent: Set<string>; fixed: Set<string> }>({ options: {}, fields: null, percent: new Set(), fixed: new Set() });

  const datasetKey = [...new Set((all ?? []).filter((t) => t.source.kind === 'notion').map((t) => t.source.datasetId))].sort().join(',');
  useEffect(() => {
    if (!live || !all || !datasetKey) return;
    const datasets = [...new Map(all.filter((t) => t.source.kind === 'notion').map((t) => [t.source.datasetId, t])).values()];
    let current = true;
    void (async () => {
      const options: Record<string, string[]> = {};
      const fields = new Set<string>();
      const percent = new Set<string>();
      const fixed = new Set<string>();
      for (const t of datasets) {
        const schema = await connector.getSchema(t.source.datasetId).catch(() => null);
        const cols = schema ? await sync.columnsFor(t.source.datasetId, schema) : await sync.columns(t);
        for (const [key, propId] of Object.entries(cols)) {
          const prop = schema?.properties.find((p) => p.id === propId);
          // A formula or rollup (often Result R) can't be written: it stays read-only here.
          if (prop && ['formula', 'rollup', 'created_time', 'last_edited_time', 'unique_id'].includes(prop.nativeType)) {
            fixed.add(key);
            continue;
          }
          fields.add(key);
          if (prop?.numberFormat === 'percent') percent.add(key);
          options[key] = [...(options[key] ?? []), ...(prop?.options ?? [])];
        }
      }
      if (current) setMeta({ options, fields, percent, fixed });
    })().catch(() => {});
    return () => {
      current = false;
    };
  }, [datasetKey, live, connector, sync]); // eslint-disable-line react-hooks/exhaustive-deps

  const used = (k: string) => (all ?? []).flatMap((t) => (Array.isArray(t.optional[k]) ? (t.optional[k] as string[]) : []));
  // Tag fields plus every column with set choices (Timeframe, Entry type…), so the journal can edit those too.
  const options = Object.fromEntries([...new Set([...CARD_FIELDS, ...Object.keys(meta.options)])].map((k) => [k, uniqueNoCase([...(meta.options[k] ?? []), ...used(k)])]));

  const MAIN_KEYS = ['profit_loss_percentage', 'result_r', 'setup', 'currency_pair', 'trade_date', 'risk_percentage'];
  const apply = async (t: StandardTrade, changes: Record<string, TradeFieldValue>, columns?: Record<string, TradeFieldValue>, undoable = false) => {
    if (live && t.source.kind === 'notion' && meta.fields)
      for (const k of Object.keys(changes).filter((k) => ADDABLE[k] && !meta.fields!.has(k))) {
        try {
          const id = await ensureColumn('/api/notion', t.source.datasetId, ADDABLE[k], 'multi_select');
          await sync.addColumn(t.source.datasetId, k, id, ADDABLE[k]);
          setMeta((m) => ({ ...m, fields: new Set([...(m.fields ?? []), k]) }));
        } catch {
          // Still saved in Taurus; it reaches Notion once the column exists.
        }
      }
    const status = statusChange({ ...t, optional: { ...t.optional, ...changes } });
    const all = status ? { ...changes, review_status: status } : changes;
    // Percent columns hold 0.0025 for 0.25%; read-only columns are left alone.
    const updated = await sync.edit(t, all, (k, v) => (meta.fixed.has(k) ? undefined : meta.percent.has(k) && typeof v === 'number' ? v / 100 : v), columns);
    setAll((prev) => (prev ? prev.map((x) => (x.id === t.id ? updated : x)) : prev));
    // Typing in notes saves every second or so: no undo toast for that.
    // What each changed field held before, to put back (custom categories by column id aren't undone).
    const before = Object.fromEntries(Object.keys(all).map((k) => [k, (MAIN_KEYS.includes(k) ? (t as unknown as Record<string, TradeFieldValue>)[k] : t.optional[k]) ?? null]));
    if (undoable && !Object.keys(changes).every((k) => ['trade_notes', 'lesson', 'observations'].includes(k))) offerUndo(`Saved ${t.currency_pair}`, () => void apply(updated, before));
    return { updated, before };
  };

  return {
    options,
    fields: meta.fields,
    syncState: (t) => sync.stateOf(t.id),
    onEdit: (t, changes, columns) => void apply(t, changes, columns, true),
    onEditAll: (trades, changes, label) =>
      void (async () => {
        const done: { updated: StandardTrade; before: Record<string, TradeFieldValue> }[] = [];
        // One after another: each edit reads the stored trade, and the Notion queue sends them in order.
        for (const t of trades) done.push(await apply(t, changes(t)));
        offerUndo(label, () => void (async () => { for (const d of done) await apply(d.updated, d.before); })());
      })(),
    onRetry: () => void sync.flush(),
    onOverwrite: (t) => void sync.flush(t.id),
  };
}
