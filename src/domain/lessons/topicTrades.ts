import { isManagement, tagGroups } from '../tags/tags';
import { dedupeTrades } from '../trades/dedupe';
import { tradeStatus } from '../trades/status';
import type { StandardTrade } from '../trades/types';

/**
 * A Knowledge topic linked to trade tags: the trades that carry them, and how those trades did against the rest.
 * Taken, missed and backtested trades are kept apart, and a trade copied into a Lab project counts once.
 */
export interface Stat {
  n: number;
  winRate: number | null;
  avgR: number | null;
}
export type Source = 'taken' | 'missed' | 'backtest';
export interface TopicTrades {
  trades: StandardTrade[];
  evidence: Record<Source, { with: Stat; without: Stat }>;
  /** Every linked tag is read during the trade (Management): the rule it supports is a management rule. */
  management: boolean;
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const stat = (l: StandardTrade[]): Stat => ({ n: l.length, winRate: l.length ? l.filter((t) => t.result_r > 0).length / l.length : null, avgR: l.length ? l.reduce((s, t) => s + t.result_r, 0) / l.length : null });

/** Every trade tag in these trades, one spelling each: what a topic can be linked to. */
export function tradeTagNames(trades: StandardTrade[]): string[] {
  const out = new Map<string, string>();
  for (const g of tagGroups(trades)) for (const t of trades) for (const v of g.values(t)) if (!out.has(key(v))) out.set(key(v), v);
  return [...out.values()].sort((a, b) => a.localeCompare(b));
}

export function topicTrades(all: StandardTrade[], tags: string[], pinned: string[] = []): TopicTrades {
  const want = new Set(tags.map(key));
  const trades = dedupeTrades(all).filter((t) => tradeStatus(t) !== 'open');
  const groups = tagGroups(trades);
  const has = (t: StandardTrade) => groups.some((g) => g.values(t).some((v) => want.has(key(v))));
  const evidence = {} as TopicTrades['evidence'];
  for (const s of ['taken', 'missed', 'backtest'] as const) {
    const pool = trades.filter((t) => tradeStatus(t) === s);
    evidence[s] = { with: stat(pool.filter(has)), without: stat(pool.filter((t) => !has(t))) };
  }
  const matched = trades.filter((t) => pinned.includes(t.id) || (want.size > 0 && has(t)));
  const linkedGroups = groups.filter((g) => trades.some((t) => g.values(t).some((v) => want.has(key(v)))));
  return {
    // Pinned examples first, then newest.
    trades: matched.sort((a, b) => Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)) || b.trade_date.localeCompare(a.trade_date)),
    evidence,
    management: linkedGroups.length > 0 && linkedGroups.every(isManagement),
  };
}

/** Enough taken and backtested trades with the tags to propose a rule from. */
export const RULE_MIN = 10;
export const ruleSample = (e: TopicTrades['evidence']) => e.taken.with.n + e.backtest.with.n;
