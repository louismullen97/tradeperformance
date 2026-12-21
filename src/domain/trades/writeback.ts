import { plainError } from '../plainError';
import { TRADE_FIELDS } from '../fields/registry';
import { applyVocabulary } from '../validation/coerce';
import type { MappingConfigRepository } from '../mapping/repository';
import { reconcileMapping } from '../mapping/reconcile';
import { createSuggestedConfig } from '../mapping/config';
import type { SourceSchema } from '../source/types';
import type { TradeRepository } from './repository';
import { tradeId, type StandardTrade, type TradeFieldValue } from './types';
import { markLabTrades } from '../lab/projects';

/**
 * Edits made to a trade in Tradelens: saved locally straight away, then sent
 * to the trade's Notion page. Unsent edits wait in a queue in this browser, so
 * nothing is lost while Notion is unreachable, and are retried later.
 */

/** Body of POST /api/notion/trades. `values` is keyed by Notion property id. */
/** Fixed-choice fields in Tradelens' own terms ("Long" → long, "Missed" → missed), so one value never shows as two. */
export const ownTerms = (values: Record<string, TradeFieldValue>) =>
  Object.fromEntries(
    Object.entries(values).map(([k, v]) => {
      const def = TRADE_FIELDS.find((f) => f.key === k);
      const r = def?.vocabulary && typeof v === 'string' ? applyVocabulary(def, v) : null;
      return [k, r?.status === 'ok' ? r.value : v];
    }),
  );

export interface UpdateTradeRequest {
  dataSourceId: string;
  /** Empty to log a new trade. */
  pageId?: string;
  values: Record<string, TradeFieldValue>;
  /** The page's last-edited time when Tradelens last synced it; a newer one in Notion is a conflict. */
  expectedLastEdited?: string;
  /** Screenshots (base64, no data: prefix) added to the page body as images, with an optional note as the caption. */
  images?: { filename: string; contentType: string; base64: string; caption?: string }[];
  /** Free notes written into the page body, above the images (for journals without a Notes column). */
  notes?: string;
}

export type SyncState = 'pending' | 'failed' | 'conflict';

export interface PendingEdit extends UpdateTradeRequest {
  tradeId: string;
  state: SyncState;
  error?: string;
}

/** Thrown by `send` when Notion has a newer version of the page. */
export class EditConflict extends Error {}

export type SendEdit = (req: UpdateTradeRequest) => Promise<{ id: string; url: string; lastEditedTime: string }>;

const KEY = 'tradelens.tradeSync.v1';

/** The journal kept in Tradelens itself (no Notion page): trades logged there have this dataset id. */
export const LOCAL_JOURNAL = 'tradelens';
const LOG_TO = 'tradelens.logTo.v1';
/** Where Log trade saves new trades on a site connected to Notion: Notion (default) or Tradelens. */
export const logsToTradelens = () => {
  try {
    return localStorage.getItem(LOG_TO) === 'tradelens';
  } catch {
    return false;
  }
};
export function setLogsToTradelens(on: boolean) {
  try {
    localStorage.setItem(LOG_TO, on ? 'tradelens' : 'notion');
  } catch {
    /* storage unavailable: stays on Notion */
  }
}

/** Merges an edit into the queue: later values for the same column win, the original sync time is kept. */
export function enqueue(queue: PendingEdit[], edit: Omit<PendingEdit, 'state'>): PendingEdit[] {
  const prev = queue.find((q) => q.tradeId === edit.tradeId);
  const merged: PendingEdit = prev
    ? { ...prev, values: { ...prev.values, ...edit.values }, state: prev.state === 'conflict' ? 'conflict' : 'pending', error: prev.state === 'conflict' ? prev.error : undefined }
    : { ...edit, state: 'pending' };
  return [...queue.filter((q) => q.tradeId !== edit.tradeId), merged];
}

export class TradeSync {
  private queue: PendingEdit[];
  private listeners = new Set<() => void>();
  private flushing: Promise<void> | null = null;

  constructor(
    private readonly trades: TradeRepository,
    private readonly mappings: MappingConfigRepository,
    private readonly send: SendEdit | null,
    private readonly storage: Storage | undefined = globalThis.localStorage,
  ) {
    try {
      this.queue = JSON.parse(storage?.getItem(KEY) ?? '[]') as PendingEdit[];
    } catch {
      this.queue = [];
    }
  }

  pending(): PendingEdit[] {
    return this.queue;
  }

  stateOf(tradeId: string): SyncState | 'synced' {
    return this.queue.find((q) => q.tradeId === tradeId)?.state ?? 'synced';
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Notion property ids for the trade's journal columns, keyed by Tradelens field key. */
  async columns(trade: StandardTrade): Promise<Record<string, string>> {
    return trade.source.kind === 'notion' ? this.columnsOf(trade.source.datasetId) : {};
  }

  /** `target` picks the import type's mapping (e.g. 'flow'); trades fall back to configs saved without one. */
  async columnsOf(datasetId: string, target = 'trades'): Promise<Record<string, string>> {
    const config = (await this.mappings.find('notion', datasetId, target)) ?? (target === 'trades' ? await this.mappings.find('notion', datasetId) : null);
    const out: Record<string, string> = {};
    for (const [key, e] of Object.entries(config?.entries ?? {})) if (e.propertyId) out[key] = e.propertyId;
    return out;
  }

  /** Like columnsOf, but first maps columns added to the journal since the last sync (as a sync would), so new ones show at once. */
  async columnsFor(datasetId: string, schema: SourceSchema): Promise<Record<string, string>> {
    const saved = (await this.mappings.find('notion', datasetId, 'trades')) ?? (await this.mappings.find('notion', datasetId));
    if (saved && saved.schemaFingerprint !== schema.fingerprint) await this.mappings.save(reconcileMapping(saved, schema, TRADE_FIELDS).config);
    // Never synced yet (a Lab project made a moment ago): map its columns as the first sync would.
    else if (!saved) await this.mappings.save(createSuggestedConfig({ id: datasetId, kind: 'notion', name: '', recordCount: null }, schema, TRADE_FIELDS));
    return this.columnsOf(datasetId);
  }

  /** Records a column just added in Notion, so edits reach it before the next sync maps it. */
  async addColumn(datasetId: string, key: string, propertyId: string, name: string, target = 'trades'): Promise<void> {
    const config = (await this.mappings.find('notion', datasetId, target)) ?? (target === 'trades' ? await this.mappings.find('notion', datasetId) : null);
    if (!config) return;
    await this.mappings.save({ ...config, entries: { ...config.entries, [key]: { fieldKey: key, propertyId, propertyNameSnapshot: name, origin: 'manual', confidence: null } }, updatedAt: new Date().toISOString() });
  }

  /**
   * Saves `changes` (field key → value) on the trade locally, then queues them for its Notion page.
   * `toNotion` converts a value into the column's format; returning undefined leaves that column alone.
   */
  async edit(
    trade: StandardTrade,
    changes: Record<string, TradeFieldValue>,
    toNotion: (key: string, v: TradeFieldValue) => TradeFieldValue | undefined = (_k, v) => v,
    /** Values for columns no field maps to, by column id: the journal's own tag categories. */
    columns: Record<string, TradeFieldValue> = {},
  ): Promise<StandardTrade> {
    const { profit_loss_percentage, result_r, setup, currency_pair, trade_date, risk_percentage, ...optional } = changes;
    // The caller's copy can predate our own last save; the stored one has Notion's latest edit time,
    // so a second edit to the same trade isn't mistaken for a change made in Notion.
    const stored = (await this.trades.list()).find((t) => t.id === trade.id);
    // Deleted meanwhile (e.g. notes still waiting to send when the trade was deleted): don't bring it back.
    if (!stored) return trade;
    trade = { ...trade, source: { ...trade.source, recordLastEditedTime: stored.source.recordLastEditedTime } };
    // A project trade closed here stays a test, never a live trade.
    const [updated] = markLabTrades<StandardTrade>([{
      ...trade,
      ...(typeof profit_loss_percentage === 'number' ? { profit_loss_percentage } : {}),
      ...(typeof result_r === 'number' ? { result_r } : {}),
      // Setup is a main field, not an extra one: a changed setup counts in every setup breakdown at once.
      ...(typeof setup === 'string' && setup.trim() ? { setup: setup.trim() } : {}),
      // Pair, date and risk are main fields too: fixing a typo here fixes every breakdown.
      ...(typeof currency_pair === 'string' && currency_pair.trim() ? { currency_pair: currency_pair.trim() } : {}),
      ...(typeof trade_date === 'string' && trade_date ? { trade_date } : {}),
      ...(typeof risk_percentage === 'number' ? { risk_percentage } : {}),
      optional: { ...trade.optional, ...ownTerms(optional) },
    }], trade.source.datasetId);
    await this.trades.upsertMany([updated]);
    const cols = await this.columns(trade);
    const values = Object.fromEntries(
      Object.entries(changes).flatMap(([k, v]) => {
        const out = cols[k] ? toNotion(k, v) : undefined;
        return out === undefined ? [] : [[cols[k], out]];
      }),
    );
    Object.assign(values, trade.source.kind === 'notion' ? columns : {});
    if (this.send && Object.keys(values).length) {
      this.save(
        enqueue(this.queue, {
          tradeId: trade.id,
          dataSourceId: trade.source.datasetId,
          pageId: trade.source.recordId,
          values,
          expectedLastEdited: trade.source.recordLastEditedTime,
        }),
      );
      void this.flush();
    }
    return updated;
  }

  /**
   * Logs a new trade straight into the Notion journal, then keeps a local copy until the next sync.
   * `toNotion` converts a value into the column's own format (e.g. 0.5% → 0.005 for percent columns).
   * Not queued offline: a retried create could add the trade twice.
   */
  async log(
    dataset: { id: string; name: string },
    fields: Record<string, TradeFieldValue>,
    toNotion: (key: string, v: TradeFieldValue) => TradeFieldValue = (_k, v) => v,
    body: Pick<UpdateTradeRequest, 'images' | 'notes'> & {
      /** Values for columns no field maps to, by column id: a Lab project's own tag categories. */
      columns?: Record<string, TradeFieldValue>;
    } = {},
  ): Promise<StandardTrade> {
    // No Notion (a tester's account, or logging to Tradelens): the trade lives in Tradelens only, with a fresh id that is unique across accounts.
    const local = !this.send || dataset.id === LOCAL_JOURNAL;
    const cols: Record<string, string> = local ? {} : await this.columnsOf(dataset.id);
    const values = { ...Object.fromEntries(Object.entries(fields).filter(([k, v]) => cols[k] && v !== null && v !== '').map(([k, v]) => [cols[k], toNotion(k, v)])), ...(!local && body.columns) };
    const page = !local && this.send
      ? await this.send({ dataSourceId: dataset.id, values, ...(body.images?.length && { images: body.images }), ...(body.notes?.trim() && { notes: body.notes }) })
      : { id: crypto.randomUUID(), url: '', lastEditedTime: new Date().toISOString() };
    if (local && body.notes?.trim() && !fields.trade_notes) fields = { ...fields, trade_notes: body.notes.trim() };
    const { trade_date, currency_pair, setup, risk_percentage, profit_loss_percentage, ...rest } = fields;
    // Keep the local copy in Tradelens' own terms ("Missed" → missed, "Open" → open) until the next sync reads it back.
    const optional = ownTerms(rest);
    const risk = Number(risk_percentage) || 0;
    const pl = Number(profit_loss_percentage) || 0;
    const trade: StandardTrade = {
      id: tradeId(local ? 'csv' : 'notion', dataset.id, page.id),
      trade_date: String(trade_date),
      currency_pair: String(currency_pair ?? ''),
      setup: String(setup ?? ''),
      risk_percentage: risk,
      profit_loss_percentage: pl,
      result_r: risk ? Math.round((pl / risk) * 100) / 100 : 0,
      optional,
      source: {
        kind: local ? 'csv' : 'notion', datasetId: dataset.id, datasetName: dataset.name, recordId: page.id, recordUrl: page.url,
        recordLastEditedTime: page.lastEditedTime, mappingConfigId: '', batchId: 'quick-log', importedAt: new Date().toISOString(), originalValues: {},
      },
    };
    // A Lab project's trade stays out of live stats straight away, as it will after the next sync.
    await this.trades.upsertMany(markLabTrades([trade], dataset.id));
    this.listeners.forEach((fn) => fn());
    return trade;
  }

  /** Forgets a trade deleted in Notion: its local copy and any edits still waiting to send. */
  async remove(trade: StandardTrade): Promise<void> {
    await this.trades.remove(trade.id);
    this.save(this.queue.filter((q) => q.tradeId !== trade.id)); // after the remove, so listeners re-read without it
  }

  /** Sends queued edits. `overwrite` sends a conflicted trade's edits anyway, replacing the Notion version. */
  flush(overwrite?: string): Promise<void> {
    if (overwrite) this.save(this.queue.map((q) => (q.tradeId === overwrite ? { ...q, state: 'pending', expectedLastEdited: undefined, error: undefined } : q)));
    this.flushing ??= this.run().finally(() => (this.flushing = null));
    return this.flushing;
  }

  private async run() {
    for (const item of this.queue.filter((q) => q.state !== 'conflict')) {
      try {
        const { lastEditedTime } = await this.send!({ dataSourceId: item.dataSourceId, pageId: item.pageId, values: item.values, expectedLastEdited: item.expectedLastEdited });
        const current = this.queue.find((q) => q.tradeId === item.tradeId);
        // Edits made while this one was in flight stay queued.
        const sameValues = current && JSON.stringify(current.values) === JSON.stringify(item.values);
        this.save(sameValues ? this.queue.filter((q) => q.tradeId !== item.tradeId) : this.queue.map((q) => (q.tradeId === item.tradeId ? { ...q, expectedLastEdited: lastEditedTime } : q)));
        const trade = (await this.trades.list()).find((t) => t.id === item.tradeId);
        if (trade) await this.trades.upsertMany([{ ...trade, source: { ...trade.source, recordLastEditedTime: lastEditedTime } }]);
      } catch (e) {
        const state: SyncState = e instanceof EditConflict ? 'conflict' : 'failed';
        this.save(this.queue.map((q) => (q.tradeId === item.tradeId ? { ...q, state, error: plainError(e, 'Sync failed.') } : q)));
      }
    }
  }

  private save(queue: PendingEdit[]) {
    this.queue = queue;
    try {
      this.storage?.setItem(KEY, JSON.stringify(queue));
    } catch {
      /* storage full or unavailable: the queue still lives for this session */
    }
    this.listeners.forEach((fn) => fn());
  }
}
