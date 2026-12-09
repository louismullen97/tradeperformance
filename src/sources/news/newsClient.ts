import type { NewsEvent } from '../../domain/news/types';

/** Fetch economic events for a date range from our backend. Never throws: news is optional. */
export async function fetchNews(from: string, to: string): Promise<{ events: NewsEvent[]; error?: string }> {
  try {
    const res = await fetch(`/api/news?from=${from}&to=${to}`);
    if (!res.ok) return { events: [], error: `HTTP ${res.status}` };
    const body = (await res.json()) as { events?: NewsEvent[]; error?: string };
    return { events: body.events ?? [], error: body.error };
  } catch {
    return { events: [], error: 'offline' };
  }
}
