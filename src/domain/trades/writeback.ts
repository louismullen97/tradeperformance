import { plainError } from '../plainError';
import type { MappingConfigRepository } from '../mapping/repository';
import type { TradeRepository } from './repository';
import { tradeId, type StandardTrade, type TradeFieldValue } from './types';

/**
 * Edits made to a trade in Tradelens: saved locally straight away, then sent
 * to the trade's Notion page. Unsent edits wait in a queue in this browser, so
 * nothing is lost while Notion is unreachable, and are retried later.
 */

/** Body of POST /api/notion/trades. `values` is keyed by Notion property id. */
export interface UpdateTradeRequest {
  dataSourceId: string;
  /** Empty to log a new trade. */
  pageId?: string;
  values: Record<string, TradeFieldValue>;
  /** The page's last-edited time when Tradelens last synced it; a newer one in Notion is a conflict. */
  expectedLastEdited?: string;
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

  /** Saves `changes` (field key → value) on the trade locally, then queues them for its Notion page. */
  async edit(trade: StandardTrade, changes: Record<string, TradeFieldValue>): Promise<StandardTrade> {
    const updated: StandardTrade = { ...trade, optional: { ...trade.optional, ...changes } };
    await this.trades.upsertMany([updated]);
    const cols = await this.columns(trade);
    const values = Object.fromEntries(Object.entries(changes).filter(([k]) => cols[k]).map(([k, v]) => [cols[k], v]));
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
  ): Promise<StandardTrade> {
    if (!this.send) throw new Error('Connect your Notion workspace to log trades.');
    const cols = await this.columnsOf(dataset.id);
    const values = Object.fromEntries(Object.entries(fields).filter(([k, v]) => cols[k] && v !== null && v !== '').map(([k, v]) => [cols[k], toNotion(k, v)]));
    const page = await this.send({ dataSourceId: dataset.id, values });
    const { trade_date, currency_pair, setup, risk_percentage, profit_loss_percentage, ...optional } = fields;
    const risk = Number(risk_percentage) || 0;
    const pl = Number(profit_loss_percentage) || 0;
    const trade: StandardTrade = {
      id: tradeId('notion', dataset.id, page.id),
      trade_date: String(trade_date),
      currency_pair: String(currency_pair ?? ''),
      setup: String(setup ?? ''),
      risk_percentage: risk,
      profit_loss_percentage: pl,
      result_r: risk ? Math.round((pl / risk) * 100) / 100 : 0,
      optional,
      source: {
        kind: 'notion', datasetId: dataset.id, datasetName: dataset.name, recordId: page.id, recordUrl: page.url,
        recordLastEditedTime: page.lastEditedTime, mappingConfigId: '', batchId: 'quick-log', importedAt: new Date().toISOString(), originalValues: {},
      },
    };
    await this.trades.upsertMany([trade]);
    return trade;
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
