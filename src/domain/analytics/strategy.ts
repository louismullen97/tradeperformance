import { isOpen, tradeStatus, type TradeStatus } from '../trades/status';
import { summarise, type TradeSummary } from '../trades/summary';
import type { StandardTrade } from '../trades/types';
import { tagGroup, tagGroups } from '../tags/tags';

/**
 * Strategy: everything recorded about one setup — trades taken, missed and
 * backtested — pooled across years so samples get large enough to say which
 * conditions and habits actually move the result. Sources are always shown
 * apart; only taken trades are real P/L.
 */

export const STATUSES: TradeStatus[] = ['taken', 'missed', 'backtest'];
export const STATUS_LABEL: Record<TradeStatus, string> = { taken: 'Live', missed: 'Missed', backtest: 'Backtest' };

/** Below this many trades a tag's numbers are shown but flagged as anecdotal. */
export const MIN_TAG_SAMPLE = 10;

/** "3 touch", "3 Touch" and "3-Touch" are the same setup; so are "V-Shape" and "V-Shapes". */
export function setupKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/(\w{3,})s\b/g, '$1');
}

export interface SetupInfo {
  key: string;
  /** The most-used spelling, preferring one with capitals. */
  label: string;
  counts: Record<TradeStatus, number>;
  total: number;
}

/** Trades imported without a setup are kept in stats but get no strategy tab. */
const UNASSIGNED = setupKey('Unassigned');

const hasCaps = (s: string) => /[A-Z]/.test(s);

/** Every setup with at least one trade, most-recorded first. Blank setups are skipped. */
export function strategySetups(trades: StandardTrade[]): SetupInfo[] {
  const byKey = new Map<string, { spellings: Map<string, number>; counts: Record<TradeStatus, number> }>();
  for (const t of trades) {
    if (isOpen(t)) continue; // no result yet
    const name = (t.setup ?? '').trim();
    if (!name) continue;
    const key = setupKey(name);
    if (!key || key === UNASSIGNED) continue;
    const entry = byKey.get(key) ?? { spellings: new Map(), counts: { taken: 0, missed: 0, backtest: 0 } };
    entry.spellings.set(name, (entry.spellings.get(name) ?? 0) + 1);
    entry.counts[tradeStatus(t) as TradeStatus]++;
    byKey.set(key, entry);
  }
  return [...byKey.entries()]
    .map(([key, e]) => {
      const label = [...e.spellings.entries()].sort((a, b) => Number(hasCaps(b[0])) - Number(hasCaps(a[0])) || b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      const total = e.counts.taken + e.counts.missed + e.counts.backtest;
      return { key, label, counts: e.counts, total };
    })
    .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
}

export interface StrategyFilter {
  setup: string;
  statuses: TradeStatus[];
  /** Calendar year, or null for every year. */
  year: string | null;
}

export function strategyTrades(trades: StandardTrade[], f: StrategyFilter): StandardTrade[] {
  return trades.filter(
    (t) => setupKey(t.setup ?? '') === f.setup && f.statuses.includes(tradeStatus(t) as TradeStatus) && (!f.year || t.trade_date.startsWith(f.year)),
  );
}

export function tradeYears(trades: StandardTrade[]): string[] {
  return [...new Set(trades.map((t) => t.trade_date.slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort().reverse();
}

/** One tag in one tag group, e.g. Technical · "Inline with HTF Trend". */
export interface TagRef {
  groupKey: string;
  tag: string;
}

export const hasTags = (t: StandardTrade, refs: TagRef[]) => refs.every((r) => tagGroup(r.groupKey).values(t).includes(r.tag));

export interface TagResult extends TagRef {
  group: string;
  stats: TradeSummary;
  lowSample: boolean;
}

/**
 * How the trades carrying each tag did, best expectancy first. Psychology stays in Psychology;
 * tags on fewer than 3 trades say nothing yet and are left out.
 */
export function tagResults(trades: StandardTrade[]): TagResult[] {
  const out: TagResult[] = [];
  for (const g of tagGroups(trades)) {
    if (g.kind === 'psychology') continue;
    for (const tag of new Set(trades.flatMap((t) => g.values(t)))) {
      const stats = summarise(trades.filter((t) => g.values(t).includes(tag)));
      if (stats.count >= 3) out.push({ groupKey: g.key, tag, group: g.label, stats, lowSample: stats.count < MIN_TAG_SAMPLE });
    }
  }
  return out.sort((a, b) => (b.stats.avgR ?? 0) - (a.stats.avgR ?? 0) || b.stats.count - a.stats.count);
}

export interface PeriodRow {
  period: string;
  stats: TradeSummary;
}

/** The setup's results by quarter (or year), oldest first — is the edge holding up? */
export function setupTrend(trades: StandardTrade[], by: 'quarter' | 'year' = 'quarter'): PeriodRow[] {
  const groups = new Map<string, StandardTrade[]>();
  for (const t of trades) {
    const y = t.trade_date.slice(0, 4);
    const m = Number(t.trade_date.slice(5, 7));
    if (!/^\d{4}$/.test(y) || !m) continue;
    const key = by === 'year' ? y : `${y} Q${Math.ceil(m / 3)}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([period, list]) => ({ period, stats: summarise(list) }));
}

/** Plan tags are saved by name; find the group each belongs to (psychology stays out, as in tagResults). */
export function planTagRefs(trades: StandardTrade[], names: string[]): TagRef[] {
  const groups = tagGroups(trades).filter((g) => g.kind !== 'psychology');
  return names.flatMap((tag) => {
    const g = groups.find((g) => trades.some((t) => g.values(t).includes(tag)));
    return g ? [{ groupKey: g.key, tag }] : [];
  });
}

/** A trade is on plan when it carries at least 2 of the plan's tags (all of them if the plan has fewer). */
export const onPlan = (t: StandardTrade, refs: TagRef[]) => refs.filter((r) => tagGroup(r.groupKey).values(t).includes(r.tag)).length >= Math.min(2, refs.length);

/** What a new plan starts with: the best-paying tags seen on 10+ trades. */
export const suggestedTags = (trades: StandardTrade[], n = 3) => tagResults(trades).filter((r) => !r.lowSample && (r.stats.avgR ?? 0) > 0).slice(0, n);
