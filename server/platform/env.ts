/**
 * What the API needs from its host. Cloudflare Pages Functions and the local
 * Vite dev server both provide this, so every route is written once.
 */

/** The subset of Cloudflare KV the app uses. */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

export interface AppEnv {
  /** Notion integration token. Server-side only. */
  NOTION_TOKEN?: string;
  /** Password for the app. Unset = no login (local development). */
  APP_PASSWORD?: string;
  /** Secret in the Notion embed links. Unset = embeds disabled. */
  EMBED_TOKEN?: string;
  store: KeyValueStore;
}

export class MemoryStore implements KeyValueStore {
  private map = new Map<string, string>();
  async get(key: string) {
    return this.map.get(key) ?? null;
  }
  async put(key: string, value: string) {
    this.map.set(key, value);
  }
}

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
