import { periodRange } from '../analytics/review';
import { getDimension } from '../analytics/dimensions';
import { isMissed, isTaken } from '../trades/status';
import { summarise } from '../trades/summary';
import type { StandardTrade } from '../trades/types';
import { MIN_TAG_SAMPLE } from '../analytics/analytics';

/**
 * Data for the small widgets embedded in Notion. Pure functions over trades,
 * computed on the server so the widgets work without Tradelens being open.
 */

export type WidgetName = 'month' | 'equity' | 'missed';

export interface MonthWidget {
  kind: 'month';
  label: string;
  trades: number;
  netPl: number;
  netAmount: number | null;
  netR: number;
  winRate: number | null;
  profitFactor: number | null;
}

export interface EquityWidget {
  kind: 'equity';
  label: string;
  metric: 'r' | 'pct';
  points: { date: string; value: number }[];
  total: number;
  trades: number;
}

export interface MissedWidget {
  kind: 'missed';
  label: string;
  missed: number;
  /** R the missed winners would have made. */
  leftOnTable: number;
  /** R lost on missed losers that you avoided. */
  avoided: number;
  patterns: { text: string; lowSample: boolean }[];
}

export type WidgetData = MonthWidget | EquityWidget | MissedWidget;

const round = (n: number, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;
const monthFmt = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function monthWidget(trades: StandardTrade[], ym: string): MonthWidget {
  const taken = trades.filter((t) => isTaken(t) && t.trade_date.startsWith(ym));
  const s = summarise(taken);
  return {
    kind: 'month',
    label: monthFmt.format(new Date(`${ym}-01T00:00:00Z`)),
    trades: s.count,
    netPl: round(s.netPl),
    netAmount: s.netAmount === null ? null : round(s.netAmount),
    netR: round(s.netR),
    winRate: s.winRate,
    profitFactor: s.profitFactor === null ? null : round(s.profitFactor),
  };
}

export function equityWidget(trades: StandardTrade[], opts: { metric: 'r' | 'pct'; from?: string; label: string }): EquityWidget {
  const taken = trades.filter((t) => isTaken(t) && (!opts.from || t.trade_date >= opts.from));
  const byDay = new Map<string, number>();
  for (const t of taken) byDay.set(t.trade_date, (byDay.get(t.trade_date) ?? 0) + (opts.metric === 'r' ? t.result_r : t.profit_loss_percentage));
  let running = 0;
  const points = [...byDay.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, v]) => ({ date, value: round((running += v)) }));
  return { kind: 'equity', label: opts.label, metric: opts.metric, points, total: points.at(-1)?.value ?? 0, trades: taken.length };
}

/** Where missed trades cluster this quarter: setup, reason, session and weekday. */
export function missedWidget(trades: StandardTrade[], today: string): MissedWidget {
  const q = periodRange('quarter', today);
  const missed = trades.filter((t) => isMissed(t) && t.trade_date >= q.start && t.trade_date <= q.end);
  const patterns: MissedWidget['patterns'] = [];
  const top = (key: string, phrase: (v: string) => string) => {
    const dim = getDimension(key);
    const counts = new Map<string, StandardTrade[]>();
    for (const t of missed) for (const v of dim.values(t)) counts.set(v, [...(counts.get(v) ?? []), t]);
    const best = [...counts.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    if (!best || best[1].length < 2) return;
    const [value, list] = best;
    const r = list.reduce((a, t) => a + Math.max(0, t.result_r), 0);
    patterns.push({
      text: `${list.length} of ${missed.length} missed trades ${phrase(value)}${r > 0 ? ` — ${round(r)}R left on the table` : ''}.`,
      lowSample: list.length < MIN_TAG_SAMPLE,
    });
  };
  top('missed_reason', (v) => `were down to “${v}”`);
  top('setup', (v) => `were ${v} setups`);
  top('trading_session', (v) => `came in the ${v} session`);
  top('weekday', (v) => `were on ${v}s`);
  return {
    kind: 'missed',
    label: q.label,
    missed: missed.length,
    leftOnTable: round(missed.filter((t) => t.result_r > 0).reduce((a, t) => a + t.result_r, 0)),
    avoided: round(-missed.filter((t) => t.result_r < 0).reduce((a, t) => a + t.result_r, 0)),
    patterns,
  };
}
