import { isOpen, tradeStatus, type TradeStatus } from '../trades/status';
import { outcomeOf, summarise, type TradeSummary } from '../trades/summary';
import type { StandardTrade } from '../trades/types';
import { tagGroups, toneOf, type TagGroupKind, type TagTone } from '../tags/tags';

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

export interface SourceEvidence {
  status: TradeStatus;
  stats: TradeSummary;
}

/** The setup's numbers per source (live, missed, backtest) plus everything combined. */
export function evidenceBySource(trades: StandardTrade[]): { sources: SourceEvidence[]; combined: TradeSummary } {
  return {
    sources: STATUSES.map((status) => ({ status, stats: summarise(trades.filter((t) => tradeStatus(t) === status)) })),
    combined: summarise(trades),
  };
}

export interface TagImpact {
  /** Tag group key (behaviour, technical, custom:<Column>, …), for focus areas. */
  groupKey: string;
  group: string;
  groupKind: TagGroupKind;
  tag: string;
  tone: TagTone;
  with: TradeSummary;
  without: TradeSummary;
  /** Average R with the tag minus without it. Null if either side is empty. */
  liftR: number | null;
  /** Share of winners / losers carrying the tag. */
  inWinners: number;
  inLosers: number;
  lowSample: boolean;
}

/**
 * For every tag on this setup's trades: how the trades with it compare with
 * those without it, and how often it appears in winners versus losers.
 */
export function tagImpact(trades: StandardTrade[]): TagImpact[] {
  const winners = trades.filter((t) => outcomeOf(t) === 'win');
  const losers = trades.filter((t) => outcomeOf(t) === 'loss');
  const out: TagImpact[] = [];
  for (const g of tagGroups(trades, { rating: true })) {
    const tags = new Set(trades.flatMap((t) => g.values(t)));
    for (const tag of tags) {
      const has = (t: StandardTrade) => g.values(t).includes(tag);
      const w = summarise(trades.filter(has));
      const wo = summarise(trades.filter((t) => !has(t)));
      out.push({
        groupKey: g.key,
        group: g.label,
        groupKind: g.kind,
        tag,
        tone: toneOf(g.kind, tag),
        with: w,
        without: wo,
        liftR: w.avgR !== null && wo.avgR !== null ? Math.round((w.avgR - wo.avgR) * 100) / 100 : null,
        inWinners: winners.length ? winners.filter(has).length / winners.length : 0,
        inLosers: losers.length ? losers.filter(has).length / losers.length : 0,
        lowSample: w.count < MIN_TAG_SAMPLE,
      });
    }
  }
  return out.sort((a, b) => Number(a.lowSample) - Number(b.lowSample) || Math.abs(b.liftR ?? 0) - Math.abs(a.liftR ?? 0) || b.with.count - a.with.count);
}

/** Tags that show up in losers at least 10 points more often than in winners — the leaks to plug. */
export function loserTags(impacts: TagImpact[], limit = 5): TagImpact[] {
  return impacts
    .filter((i) => i.groupKind !== 'rating' && i.inLosers - i.inWinners >= 0.1 && i.with.count >= 3 && i.tone !== 'good')
    .sort((a, b) => b.inLosers - b.inWinners - (a.inLosers - a.inWinners))
    .slice(0, limit);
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

export interface Suggestion {
  kind: 'require' | 'avoid' | 'watch';
  groupKey: string;
  tag: string;
  group: string;
  text: string;
  evidence: string;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const r = (n: number | null) => (n === null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(2)}R`);

/**
 * Plain-English rules the evidence supports. Only tags with a reasonable
 * sample are used, and the lift has to be meaningful (≥ 0.3R).
 */
export function planSuggestions(setupLabel: string, impacts: TagImpact[], limit = 4): Suggestion[] {
  const solid = impacts.filter((i) => !i.lowSample && i.liftR !== null && i.without.count >= 3 && i.groupKind !== 'rating');
  const out: Suggestion[] = [];
  for (const i of [...solid].sort((a, b) => (b.liftR ?? 0) - (a.liftR ?? 0))) {
    if ((i.liftR ?? 0) < 0.3 || i.tone === 'bad') break;
    out.push({
      kind: 'require',
      groupKey: i.groupKey,
      tag: i.tag,
      group: i.group,
      text: `Prioritise ${setupLabel} when “${i.tag}” is present.`,
      evidence: `${r(i.with.avgR)} avg with it vs ${r(i.without.avgR)} without (${i.with.count} trades).`,
    });
    if (out.length >= Math.ceil(limit / 2)) break;
  }
  for (const i of [...solid].sort((a, b) => (a.liftR ?? 0) - (b.liftR ?? 0))) {
    if ((i.liftR ?? 0) > -0.3 || i.tone === 'good') break;
    out.push({
      kind: i.groupKind === 'behaviour' || i.groupKind === 'psychology' ? 'watch' : 'avoid',
      groupKey: i.groupKey,
      tag: i.tag,
      group: i.group,
      text:
        i.groupKind === 'behaviour' || i.groupKind === 'psychology'
          ? `“${i.tag}” is costing you on ${setupLabel} — make it a focus area.`
          : `Skip ${setupLabel} when “${i.tag}”.`,
      evidence: `In ${pct(i.inLosers)} of losers vs ${pct(i.inWinners)} of winners · ${r(i.with.avgR)} avg with it (${i.with.count} trades).`,
    });
    if (out.length >= limit) break;
  }
  return out;
}
