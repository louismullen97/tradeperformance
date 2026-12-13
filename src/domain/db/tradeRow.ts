import type { StandardTrade } from '../trades/types';
import { tradeStatus } from '../trades/status';

/** A trade as the database stores it: core columns for queries, everything else in props (shared by app and server). */
export interface TradeRow {
  id: string;
  notion_id: string | null;
  status: string;
  trade_date: string;
  currency_pair: string;
  setup: string;
  direction: 'long' | 'short' | null;
  timeframe: string | null;
  risk_percentage: number;
  result_r: number;
  profit_loss_percentage: number;
  /** JSON: the trade's optional fields plus `_source`, so a row turns back into the same trade. */
  props: string;
  import_hash: string;
  seq?: number;
  version?: number;
  deleted_at?: string | null;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** FNV-1a: a short fingerprint so an unchanged trade isn't written again on every import. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36) + s.length.toString(36);
}

export function toTradeRow(t: StandardTrade): TradeRow {
  const { originalValues: _drop, ...source } = t.source;
  const dir = String(t.optional.direction ?? '').toLowerCase();
  const props = JSON.stringify({ ...t.optional, _source: source });
  const row = {
    id: t.id,
    notion_id: t.source.kind === 'notion' ? t.source.recordId : null,
    status: tradeStatus(t),
    trade_date: t.trade_date,
    currency_pair: t.currency_pair,
    setup: t.setup ?? '',
    direction: dir === 'long' || dir === 'short' ? dir : null,
    timeframe: typeof t.optional.timeframe === 'string' ? t.optional.timeframe : null,
    risk_percentage: num(t.risk_percentage),
    result_r: num(t.result_r),
    profit_loss_percentage: num(t.profit_loss_percentage),
    props,
  } satisfies Omit<TradeRow, 'import_hash'>;
  return { ...row, import_hash: hash(JSON.stringify(row)) };
}

export function fromTradeRow(r: TradeRow): StandardTrade {
  let props: Record<string, unknown> = {};
  try {
    props = JSON.parse(r.props);
  } catch {
    /* a damaged props cell still gives the core trade */
  }
  const { _source, ...optional } = props;
  const source = (_source ?? { kind: 'notion', datasetId: 'tradelens', datasetName: 'Tradelens', recordId: r.notion_id ?? r.id, mappingConfigId: '', batchId: '', importedAt: '' }) as Omit<StandardTrade['source'], 'originalValues'>;
  return {
    id: r.id,
    trade_date: r.trade_date,
    currency_pair: r.currency_pair,
    setup: r.setup,
    risk_percentage: r.risk_percentage,
    result_r: r.result_r,
    profit_loss_percentage: r.profit_loss_percentage,
    optional: optional as StandardTrade['optional'],
    source: { ...source, originalValues: {} },
  };
}
