import type { KeyValueStore } from '../platform/env';
import type { NewsEvent } from '../../src/domain/news/types';
import type { NewsProvider } from './provider';

const NEWS_KEY = 'news-cache';

interface CacheFile {
  fetchedAt: string | null;
  events: NewsEvent[];
  /** Last failed refresh: the feed rate-limits, and retrying on every page view keeps it blocking us. */
  failedAt?: string;
  error?: string;
}
const BACKOFF_MS = 15 * 60 * 1000;

/**
 * Accumulating news cache. Each refresh merges the provider's events into what
 * is stored, so weeks seen before stay available after the feed moves on.
 * Refreshes at most once per `ttlMs` to respect the provider's rate limits.
 */
export class NewsCache {
  private state: CacheFile | null = null;
  private inflight: Promise<void> | null = null;

  constructor(
    private readonly provider: NewsProvider,
    private readonly store: KeyValueStore,
    private readonly ttlMs = 60 * 60 * 1000,
    private readonly now = () => Date.now(),
  ) {}

  private async load(): Promise<CacheFile> {
    if (this.state) return this.state;
    try {
      const raw = await this.store.get(NEWS_KEY);
      this.state = raw ? (JSON.parse(raw) as CacheFile) : { fetchedAt: null, events: [] };
    } catch {
      this.state = { fetchedAt: null, events: [] };
    }
    return this.state;
  }

  private async refreshIfStale(): Promise<void> {
    const state = await this.load();
    const age = state.fetchedAt ? this.now() - Date.parse(state.fetchedAt) : Infinity;
    if (age < this.ttlMs) return;
    if (state.failedAt && this.now() - Date.parse(state.failedAt) < BACKOFF_MS) throw new Error(state.error ?? 'News refresh failed');
    this.inflight ??= (async () => {
      try {
        const fresh = await this.provider.fetchEvents();
        const byId = new Map(state.events.map((e) => [e.id, e]));
        for (const e of fresh) byId.set(e.id, e);
        this.state = { fetchedAt: new Date(this.now()).toISOString(), events: [...byId.values()].sort((a, b) => a.datetime.localeCompare(b.datetime)) };
        await this.store.put(NEWS_KEY, JSON.stringify(this.state));
      } catch (e) {
        this.state = { ...state, failedAt: new Date(this.now()).toISOString(), error: e instanceof Error ? e.message : 'News refresh failed' };
        await this.store.put(NEWS_KEY, JSON.stringify(this.state)).catch(() => {});
        throw e;
      } finally {
        this.inflight = null;
      }
    })();
    await this.inflight;
  }

  /** Events between two ISO dates (inclusive). Serves cached data if the provider fails. */
  async events(from?: string, to?: string): Promise<{ events: NewsEvent[]; stale: boolean; error?: string }> {
    let error: string | undefined;
    try {
      await this.refreshIfStale();
    } catch (e) {
      error = e instanceof Error ? e.message : 'News refresh failed';
    }
    const state = await this.load();
    const events = state.events.filter((e) => (!from || e.datetime.slice(0, 10) >= addDays(from, -1)) && (!to || e.datetime.slice(0, 10) <= addDays(to, 1)));
    return { events, stale: !!error, error };
  }
}

function addDays(iso: string, n: number) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
