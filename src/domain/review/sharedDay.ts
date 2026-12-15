import type { PairOutcome } from '../forecast/forecast';
import type { StandardTrade } from '../trades/types';
import type { DailyReview } from './daily';

/** Which parts of a published daily review visitors see. Scores, R and the forecast always show; money never does. */
export interface DaySections {
  trades: boolean;
  missed: boolean;
  psych: boolean;
  notes: boolean;
}
export const ALL_SECTIONS: DaySections = { trades: true, missed: true, psych: true, notes: true };

export interface SharedTrade {
  pair: string;
  direction: string | null;
  setup: string;
  detail: string;
  r: number;
  notes: string | null;
  /** The trade's Notion page: its charts are read fresh each time the link is opened. */
  pageId?: string;
  images?: { url: string; name?: string }[];
}
/** A daily review as published: a snapshot made when you press Publish (again to update it). */
export interface SharedDay {
  date: string;
  netR: number;
  count: number;
  won: number;
  performanceScore: number | null;
  flowScore: number | null;
  forecast: { pair: string; bias: string | null; setups: string[]; outcome: PairOutcome | null }[];
  trades?: SharedTrade[];
  missed?: (Omit<SharedTrade, 'pageId' | 'images'> & { reason: string | null })[];
  psych?: { wins: string[]; mistakes: string[]; emotions: string[] };
  notes?: { observations: string | null; decisions: string | null; lesson: string | null };
}

const text = (t: StandardTrade, k: string) => (typeof t.optional?.[k] === 'string' && (t.optional[k] as string).trim()) || null;
const one = (t: StandardTrade): Omit<SharedTrade, 'pageId'> => ({
  pair: t.currency_pair,
  direction: text(t, 'direction'),
  setup: t.setup,
  detail: [t.setup, text(t, 'trading_session'), text(t, 'timeframe')].filter(Boolean).join(' · '),
  r: t.result_r,
  notes: text(t, 'trade_notes'),
});

/** Builds the snapshot, leaving out the sections switched off and anything in money (balances, P/L %, risk %, account). */
export function sharedDay(
  date: string,
  taken: StandardTrade[],
  missed: StandardTrade[],
  entry: DailyReview,
  forecast: SharedDay['forecast'],
  sections: DaySections,
): SharedDay {
  return {
    date,
    netR: taken.reduce((s, t) => s + t.result_r, 0),
    count: taken.length,
    won: taken.filter((t) => t.result_r > 0).length,
    performanceScore: entry.performanceScore,
    flowScore: entry.flowScore,
    forecast,
    ...(sections.trades && { trades: taken.map((t) => ({ ...one(t), ...(t.source.kind === 'notion' && { pageId: t.source.recordId }) })) }),
    ...(sections.missed && { missed: missed.map((t) => ({ ...one(t), reason: text(t, 'missed_reason') })) }),
    ...(sections.psych && { psych: { wins: entry.wins, mistakes: entry.mistakes, emotions: entry.emotions } }),
    ...(sections.notes && { notes: { observations: entry.observations, decisions: entry.decisions, lesson: entry.lesson } }),
  };
}
