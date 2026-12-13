export type NewsImpact = 'high' | 'medium' | 'low' | 'holiday';

/** One scheduled economic release, provider-independent. */
export interface NewsEvent {
  id: string;
  /** Release time as an ISO 8601 timestamp with offset. */
  datetime: string;
  /** Three-letter currency affected, e.g. USD. */
  currency: string;
  title: string;
  impact: NewsImpact;
  forecast?: string;
  previous?: string;
  /** Projected from the usual schedule, not yet published by the feed. */
  expected?: boolean;
  /** Local display fields, filled in by `groupByLocalDate`. */
  date?: string;
  time?: string;
}

/**
 * Group events by the trader's local calendar date (a 13:30 London release
 * belongs to that London day). Only events at or above `minImpact` are kept.
 */
export function groupByLocalDate(
  events: NewsEvent[],
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
  minImpact: NewsImpact = 'high',
): Map<string, NewsEvent[]> {
  const rank: Record<NewsImpact, number> = { holiday: 0, low: 1, medium: 2, high: 3 };
  const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false });
  const out = new Map<string, NewsEvent[]>();
  for (const e of events) {
    if (rank[e.impact] < rank[minImpact]) continue;
    const d = new Date(e.datetime);
    if (Number.isNaN(d.getTime())) continue;
    const date = dateFmt.format(d);
    const list = out.get(date) ?? [];
    list.push({ ...e, date, time: timeFmt.format(d) });
    out.set(date, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.datetime.localeCompare(b.datetime));
  return out;
}

/**
 * The US jobs report (NFP) for months the news feed hasn't published yet: the feed only covers this week.
 * BLS releases it on the third Friday after the week containing the 12th of the month before.
 * shortcut: only NFP is projected; add CPI and FOMC from their published calendars if those are wanted.
 */
export function expectedNews(from: string, to: string, after: string): NewsEvent[] {
  const out: NewsEvent[] = [];
  const start = new Date(`${from}T00:00:00Z`);
  for (let y = start.getUTCFullYear(), m = start.getUTCMonth() - 1; ; m++) {
    const twelfth = new Date(Date.UTC(y, m, 12));
    const weekEnd = new Date(twelfth.getTime() + (6 - twelfth.getUTCDay()) * 864e5);
    const release = new Date(weekEnd.getTime() + (6 + 14) * 864e5);
    // Holidays: early January moves a week later; a Friday 3 or 4 July moves to the Thursday.
    if (release.getUTCMonth() === 0 && release.getUTCDate() <= 3) release.setUTCDate(release.getUTCDate() + 7);
    if (release.getUTCMonth() === 6 && (release.getUTCDate() === 3 || release.getUTCDate() === 4)) release.setUTCDate(release.getUTCDate() - 1);
    const date = release.toISOString().slice(0, 10);
    if (date > to) break;
    if (date >= from && date > after) out.push({ id: `expected-nfp-${date}`, datetime: `${date}T13:30:00Z`, currency: 'USD', title: 'Non-Farm Employment Change (expected date)', impact: 'high', expected: true });
  }
  return out;
}
