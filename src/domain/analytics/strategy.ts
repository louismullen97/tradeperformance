import { isOpen, tradeStatus, type TradeStatus } from '../trades/status';
import { summarise, type TradeSummary } from '../trades/summary';
import type { StandardTrade } from '../trades/types';
import { isFeeling, psychologyTone, tagGroup, tagGroups } from '../tags/tags';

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
const NUMBER_WORDS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };

export function setupKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (w) => NUMBER_WORDS[w]) // "Three touch" is "3 Touch"
    .replace(/(\w{3,})s\b/g, '$1');
}

/**
 * Tags to offer first in one tag field for a setup: the ones used with it, most used first, then its
 * Trading plan tags. Null when the setup has neither, so the picker shows every tag as before.
 */
export function setupTags(trades: StandardTrade[], field: string, setup: string, plan: string[] = []): { tag: string; count: number }[] | null {
  const key = setupKey(setup);
  if (!key) return null;
  const counts = new Map<string, number>();
  for (const t of trades) {
    const v = t.optional?.[field];
    if (setupKey(t.setup ?? '') === key && Array.isArray(v)) for (const x of v) counts.set(String(x), (counts.get(String(x)) ?? 0) + 1);
  }
  const out = [...counts].sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({ tag, count }));
  for (const tag of plan) if (!counts.has(tag)) out.push({ tag, count: 0 });
  return out.length ? out : null;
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
 * How the trades carrying each tag did, best expectancy first. Psychology stays in Psychology
 * (`feelings` lists the good feelings instead); tags on fewer than 3 trades say nothing yet.
 */
export function tagResults(trades: StandardTrade[], feelings = false): TagResult[] {
  const out: TagResult[] = [];
  for (const g of tagGroups(trades)) {
    for (const tag of new Set(trades.flatMap((t) => g.values(t)))) {
      // A feeling counts as one wherever it was tagged, so "Patient" in a technical column stays out of technical lists.
      const feeling = g.kind === 'psychology' || isFeeling(tag);
      if (feeling !== feelings || (feelings && psychologyTone(tag) !== 'good')) continue;
      const stats = summarise(trades.filter((t) => g.values(t).includes(tag)));
      if (stats.count >= 3) out.push({ groupKey: g.key, tag, group: g.label, stats, lowSample: stats.count < MIN_TAG_SAMPLE });
    }
  }
  return out.sort((a, b) => (b.stats.avgR ?? 0) - (a.stats.avgR ?? 0) || b.stats.count - a.stats.count);
}

/** Plan tags are saved by name; find the group each belongs to. Psychology stays out, except for main rules (`feelings`). */
export function planTagRefs(trades: StandardTrade[], names: string[], feelings = false): TagRef[] {
  const groups = tagGroups(trades).filter((g) => feelings || g.kind !== 'psychology');
  return names.flatMap((tag) => {
    const g = groups.find((g) => trades.some((t) => g.values(t).includes(tag)));
    return g ? [{ groupKey: g.key, tag }] : [];
  });
}

/**
 * A trade is on plan when it carries every main rule and at least 2 of the setup's plan tags
 * (all of them if the plan has fewer). Missing a main rule is off plan, whatever else it has.
 */
export const onPlan = (t: StandardTrade, refs: TagRef[], mainRefs: TagRef[] = []) =>
  hasTags(t, mainRefs) && refs.filter((r) => tagGroup(r.groupKey).values(t).includes(r.tag)).length >= Math.min(2, refs.length);

/** Main rules (non-negotiables for every setup) are saved as one Playbook row with this Setup name. */
export const MAIN_RULES = 'Main rules';
export const isMainRules = (e: { setup: string }) => setupKey(e.setup) === setupKey(MAIN_RULES);

/**
 * Tags that look like main rules rather than setup rules: on at least 80% of the winning trades
 * of every setup (2 or more setups, each with 3+ wins).
 */
export function mainRuleCandidates(trades: StandardTrade[], share = 0.8): string[] {
  const g = tagGroup('pre_positive');
  const wins = new Map<string, StandardTrade[]>();
  for (const t of trades) {
    const key = setupKey(t.setup ?? '');
    if (key && key !== UNASSIGNED && (t.result_r ?? 0) > 0 && STATUSES.includes(tradeStatus(t) as TradeStatus)) wins.set(key, [...(wins.get(key) ?? []), t]);
  }
  const setups = [...wins.values()].filter((w) => w.length >= 3);
  if (setups.length < 2) return [];
  const tags = new Set(setups.flat().flatMap((t) => g.values(t)));
  return [...tags].filter((tag) => setups.every((w) => w.filter((t) => g.values(t).includes(tag)).length >= share * w.length)).sort();
}

/** Main rules can also be the feelings every trade needs (Patient, Calm): good feelings on 3+ trades. */
export const feelingOptions = (trades: StandardTrade[]) => tagResults(trades, true);

/** A plan is built from Technical tags only: the conditions you can see on the chart before entering. */
export const planOptions = (trades: StandardTrade[]) => tagResults(trades).filter((r) => r.groupKey === 'pre_positive');

/** What a new plan starts with: the best-paying technical tags, those seen on 10+ trades first (a small journal has few). */
export const suggestedTags = (trades: StandardTrade[], n = 3) =>
  planOptions(trades)
    .filter((r) => (r.stats.avgR ?? 0) > 0)
    .sort((a, b) => Number(a.lowSample) - Number(b.lowSample))
    .slice(0, n);
