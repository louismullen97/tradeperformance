import { formatPair, samePair } from '../trades/pair';
import { tradeStatus } from '../trades/status';
import type { StandardTrade } from '../trades/types';

/**
 * The weekend forecast: one watchlist built over three days.
 * Friday flags pairs, Saturday plans them and is locked, Sunday adds Mark's view (SMB) beside yours,
 * and during the week each pair is scored against what the market and your trades did.
 */
export type Bias = 'Long' | 'Short' | 'Neutral';
export type Rank = 'A' | 'B' | 'C';

export interface WatchRow {
  id: string;
  pair: string;
  /** Friday: worth a look, with a one-line why. */
  bias: Bias | null;
  why: string;
  /** Saturday: the plan, in the journal's own categories. */
  htf: string[];
  structure: string[];
  trigger: string[];
  setup: string;
  ifThen: string;
  invalid: string;
  rank: Rank | null;
  /** Sunday: Mark's read of the pair; null when he didn't cover it. */
  mark: { bias: Bias | null; note: string } | null;
  /** Added on Sunday from Mark's list: a pair you didn't have. */
  fromMark?: boolean;
  /** During the week: did the pair give the setup? */
  setupCame?: boolean | null;
}

export interface Weekend {
  /** The Monday of the week being forecast, YYYY-MM-DD. */
  weekOf: string;
  rows: WatchRow[];
  /** Saturday's list locked before watching Mark, ISO time. */
  lockedAt: string | null;
  gaps: string;
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return ymd(new Date(y, m - 1, d + n));
};

/** Friday to Sunday forecast the coming week; Monday to Thursday score the current one. */
export function weekOf(now = new Date()): string {
  const dow = now.getDay();
  const toMonday = dow === 0 ? 1 : dow >= 5 ? 8 - dow : 1 - dow;
  return ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + toMonday));
}

/** Which step the day opens on: 0 Friday, 1 Saturday, 2 Sunday, 3 the week. */
export function stepFor(now = new Date()): number {
  return ({ 5: 0, 6: 1, 0: 2 } as Record<number, number>)[now.getDay()] ?? 3;
}

export const blankWeekend = (week: string): Weekend => ({ weekOf: week, rows: [], lockedAt: null, gaps: '' });

export function blankRow(pair: string, fromMark = false): WatchRow {
  return { id: crypto.randomUUID(), pair: formatPair(pair), bias: null, why: '', htf: [], structure: [], trigger: [], setup: '', ifThen: '', invalid: '', rank: null, mark: fromMark ? { bias: null, note: '' } : null, fromMark };
}

export type Compare = 'agree' | 'different' | 'missed' | 'mine';
export const COMPARE_LABEL: Record<Compare, string> = { agree: 'Agree', different: 'Different', missed: 'Missed', mine: 'Only mine' };

export function compare(r: WatchRow): Compare {
  if (r.fromMark) return 'missed';
  if (!r.mark) return 'mine';
  return r.mark.bias && r.bias && r.mark.bias !== r.bias ? 'different' : 'agree';
}

/** Taken and missed trades on a pair in the forecast week (Monday to Sunday). */
export function weekTrades(trades: StandardTrade[], week: string, pair: string): StandardTrade[] {
  const end = addDays(week, 6);
  return trades.filter((t) => {
    const d = t.trade_date.slice(0, 10);
    const s = tradeStatus(t);
    return d >= week && d <= end && (s === 'taken' || s === 'missed' || s === 'open') && samePair(t.currency_pair, pair);
  });
}

export interface WeekScore {
  /** Pairs that gave a setup this week. */
  came: number;
  mine: number;
  mark: number;
  taken: number;
}

/** Of the pairs that gave a setup: how many you had on Saturday, how many Mark had, how many you took. */
export function score(w: Weekend, trades: StandardTrade[]): WeekScore {
  const came = w.rows.filter((r) => r.setupCame);
  return {
    came: came.length,
    mine: came.filter((r) => !r.fromMark).length,
    mark: came.filter((r) => r.mark).length,
    taken: came.filter((r) => weekTrades(trades, w.weekOf, r.pair).some((t) => tradeStatus(t) !== 'missed')).length,
  };
}
