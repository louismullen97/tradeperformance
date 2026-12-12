import { psychologyTone, tagsOf as tradeTags } from '../tags/tags';
import { isBacktest, isTaken } from '../trades/status';
import { summarise } from '../trades/summary';
import type { StandardTrade } from '../trades/types';
import { MIN_TAG_SAMPLE } from './analytics';

/** Psychology before and after the trade (Behaviour now counts as post-trade psychology). */
const tagsOf = (t: StandardTrade, key?: string): string[] => {
  if (!key) return [...new Set([...tradeTags(t).prePsychology, ...tradeTags(t).postPsychology])];
  const v = t.optional[key];
  return Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(/\s*,\s*/) : [];
};

export interface PsychologyRow {
  tag: string;
  /** Taken trades carrying the tag. */
  taken: number;
  wins: number;
  losses: number;
  breakeven: number;
  /** Missed trades carrying the tag. */
  missed: number;
  winRate: number | null;
  avgR: number | null;
  netR: number;
  /** Share of all tagged occurrences (taken + missed) that were missed. */
  missedShare: number;
  lowSample: boolean;
}

/**
 * Wins, losses and missed trades per psychology tag. Missed trades are counted
 * separately so "Fear of losing" shows up where it matters — on trades not taken.
 */
export function psychologyBreakdown(trades: StandardTrade[], key?: string): PsychologyRow[] {
  const tags = new Set(trades.flatMap((t) => tagsOf(t, key)));
  const rows: PsychologyRow[] = [];
  for (const tag of tags) {
    const all = trades.filter((t) => !isBacktest(t) && tagsOf(t, key).includes(tag));
    const taken = all.filter((t) => isTaken(t));
    const missed = all.length - taken.length;
    const s = summarise(taken);
    rows.push({
      tag,
      taken: taken.length,
      wins: s.wins,
      losses: s.losses,
      breakeven: s.breakeven,
      missed,
      winRate: s.winRate,
      avgR: s.avgR,
      netR: s.netR,
      missedShare: all.length ? missed / all.length : 0,
      lowSample: all.length < MIN_TAG_SAMPLE,
    });
  }
  return rows.sort((a, b) => b.taken + b.missed - (a.taken + a.missed) || a.tag.localeCompare(b.tag));
}

export { tagsOf as psychologyTagsOf };

/** Calm psychology tags, judged by what they mean rather than how the trades ended: the states worth trading in. */
export const goodStates = (trades: StandardTrade[]) => new Set(psychologyBreakdown(trades).filter((r) => psychologyTone(r.tag) === 'good').map((r) => r.tag));

/** Caution tags whose taken trades still averaged above 0R, best first: luck or edge? */
export const wonAnyway = (trades: StandardTrade[]) =>
  psychologyBreakdown(trades)
    .filter((r) => psychologyTone(r.tag) === 'bad' && r.taken > 0 && (r.avgR ?? 0) > 0)
    .sort((a, b) => (b.avgR ?? 0) - (a.avgR ?? 0));

export interface StateRow {
  key: string;
  trades: number;
  /** Share of trades taken only in good states. */
  goodShare: number;
  goodR: number | null;
  poorR: number | null;
  commonPoor: string | null;
}

/** Per setup (or timeframe): how often you traded with a clear head, and what clear and poor states were worth. */
export function stateBy(trades: StandardTrade[], keyOf: (t: StandardTrade) => string, good: Set<string>): StateRow[] {
  const groups = new Map<string, StandardTrade[]>();
  for (const t of trades) if (isTaken(t) && tagsOf(t).length && keyOf(t)) groups.set(keyOf(t), [...(groups.get(keyOf(t)) ?? []), t]);
  return [...groups.entries()]
    .map(([key, list]) => {
      const clear = list.filter((t) => tagsOf(t).every((g) => good.has(g)));
      const poor = list.filter((t) => !clear.includes(t));
      const counts = new Map<string, number>();
      for (const t of poor) for (const g of tagsOf(t)) if (!good.has(g)) counts.set(g, (counts.get(g) ?? 0) + 1);
      return {
        key,
        trades: list.length,
        goodShare: clear.length / list.length,
        goodR: summarise(clear).avgR,
        poorR: summarise(poor).avgR,
        commonPoor: [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      };
    })
    .sort((a, b) => b.trades - a.trades);
}
