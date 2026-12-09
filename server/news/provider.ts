import type { NewsEvent, NewsImpact } from '../../src/domain/news/types';

/** Any economic-calendar source. A paid provider with history can implement this later. */
export interface NewsProvider {
  readonly name: string;
  fetchEvents(): Promise<NewsEvent[]>;
}

interface FairEconomyEvent {
  title: string;
  country: string;
  date: string; // ISO with offset
  impact: string; // High | Medium | Low | Holiday | Non-Economic
  forecast?: string;
  previous?: string;
}

const IMPACT: Record<string, NewsImpact> = { high: 'high', medium: 'medium', low: 'low', holiday: 'holiday' };

export function eventId(e: { datetime: string; currency: string; title: string }) {
  return `${e.datetime}|${e.currency}|${e.title}`.toLowerCase();
}

export function parseFairEconomy(rows: FairEconomyEvent[]): NewsEvent[] {
  return rows
    .filter((r) => r && r.title && r.date && IMPACT[String(r.impact).toLowerCase()])
    .map((r) => {
      const base = { datetime: r.date, currency: r.country.toUpperCase(), title: r.title.trim() };
      return {
        ...base,
        id: eventId(base),
        impact: IMPACT[r.impact.toLowerCase()],
        forecast: r.forecast || undefined,
        previous: r.previous || undefined,
      };
    });
}

/**
 * ForexFactory's public weekly calendar feed (free, no key). It only covers
 * the current week, so the server keeps every week it has seen in a cache.
 */
export class FairEconomyWeeklyProvider implements NewsProvider {
  readonly name = 'ForexFactory weekly feed';
  constructor(
    private readonly url = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
    // Wrapped: Cloudflare Workers reject a bare `fetch` called as a method ("Illegal invocation").
    private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async fetchEvents(): Promise<NewsEvent[]> {
    // The feed sits behind bot protection that turns away requests without a browser-like User-Agent (Workers send none).
    const res = await this.fetchImpl(this.url, { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; Tradelens/1.0)' } });
    if (!res.ok) throw new Error(`News feed returned HTTP ${res.status}`);
    const text = await res.text();
    try {
      return parseFairEconomy(JSON.parse(text) as FairEconomyEvent[]);
    } catch {
      throw new Error('News feed sent a page instead of data (blocked or rate-limited)');
    }
  }
}
