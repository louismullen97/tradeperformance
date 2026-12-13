import { mirrored } from '../sync/mirror';
import { DAILY_TAGS } from './daily';
import { isMissed } from '../trades/status';
import type { StandardTrade } from '../trades/types';

/** One mistake tagged in a weekly review, optionally on the trade it happened in. */
export interface MistakeEntry {
  tag: string;
  tradeId?: string;
}
/** Week plan key (week:2026-11-23) → that week's mistakes. */
export type MistakeLog = Record<string, MistakeEntry[]>;

const KEY = 'tradelens.mistakes.v1';
const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);

// Kept in this browser and copied to Tradelens' database with the reflection answers.
export function loadMistakeLog(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): MistakeLog {
  try {
    const v: unknown = JSON.parse(storage?.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as MistakeLog) : {};
  } catch {
    return {};
  }
}

export function saveMistakes(weekKey: string, list: MistakeEntry[], storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify({ ...loadMistakeLog(storage), [weekKey]: list }));
    mirrored(KEY, storage);
  } catch {
    // Private mode or full storage: the tags stay on screen but won't persist.
  }
}

/** The list you pick from: the usual ones plus every mistake you've tagged before. */
export const mistakeOptions = (log: MistakeLog) => [...new Set([...DAILY_TAGS.mistakes, ...Object.values(log).flatMap((l) => l.map((m) => m.tag))])];

/** R a mistake cost on its trade: the loss on a taken trade, the R left behind on a missed winner. 0 otherwise. */
export function mistakeCost(t: StandardTrade | undefined): number {
  if (!t) return 0;
  if (isMissed(t)) return t.result_r > 0 ? -t.result_r : 0;
  return Math.min(0, t.result_r);
}

/** Week starts (Mondays) of every week that overlaps the range. */
export function weeksIn(range: { start: string; end: string }): string[] {
  const d = utc(range.start);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const out: string[] = [];
  for (; iso(d) <= range.end; d.setTime(d.getTime() + 7 * DAY)) out.push(iso(d));
  return out;
}

export interface MistakePattern {
  tag: string;
  /** Count per week, in the order of `weeks`. */
  perWeek: number[];
  total: number;
  /** Count over the previous period of the same length. */
  prevTotal: number;
  /** Summed cost in R of the trades it was tagged on (≤ 0). */
  costR: number;
  /** Tagged in more than one week of the period. */
  repeating: boolean;
}

/** Mistakes × week for a month or quarter, most frequent first, with the change against the previous period. */
export function mistakePatterns(log: MistakeLog, range: { start: string; end: string }, prev: { start: string; end: string }, trades: StandardTrade[]): { weeks: string[]; rows: MistakePattern[] } {
  const weeks = weeksIn(range);
  const byId = new Map(trades.map((t) => [t.id, t]));
  const prevWeeks = new Set(weeksIn(prev).filter((w) => !weeks.includes(w)));
  const rows = new Map<string, MistakePattern>();
  const row = (tag: string) => rows.get(tag) ?? rows.set(tag, { tag, perWeek: weeks.map(() => 0), total: 0, prevTotal: 0, costR: 0, repeating: false }).get(tag)!;
  for (const [key, list] of Object.entries(log)) {
    const week = key.slice(key.indexOf(':') + 1);
    const i = weeks.indexOf(week);
    for (const m of list) {
      if (!m.tag.trim()) continue;
      if (i >= 0) {
        const r = row(m.tag);
        r.perWeek[i] += 1;
        r.total += 1;
        r.costR += mistakeCost(m.tradeId ? byId.get(m.tradeId) : undefined);
      } else if (prevWeeks.has(week)) row(m.tag).prevTotal += 1;
    }
  }
  const list = [...rows.values()].filter((r) => r.total > 0);
  for (const r of list) {
    r.repeating = r.perWeek.filter((n) => n > 0).length > 1;
    r.costR = Math.round(r.costR * 100) / 100;
  }
  return { weeks, rows: list.sort((a, b) => b.total - a.total || a.costR - b.costR || a.tag.localeCompare(b.tag)) };
}
