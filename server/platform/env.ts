/**
 * What the API needs from its host. Cloudflare Pages Functions and the local
 * Vite dev server both provide this, so every route is written once.
 */

/** The subset of Cloudflare KV the app uses. */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

import type { BlobStore } from '../db/handler';
import type { Sql } from '../db/sql';

export interface AppEnv {
  /** Notion integration token. Server-side only. */
  NOTION_TOKEN?: string;
  /** Password for the app. Unset = no login (local development). */
  APP_PASSWORD?: string;
  /** Secret in the Notion embed links. Unset = embeds disabled. */
  EMBED_TOKEN?: string;
  /** Signs account sessions. Falls back to APP_PASSWORD. */
  SESSION_SECRET?: string;
  /** Who may create an account: comma-separated emails, or "*" for anyone. Unset = nobody new. */
  INVITE_EMAILS?: string;
  /** Signing in with this email (Google or code) opens the owner's account, the one behind APP_PASSWORD. */
  OWNER_EMAIL?: string;
  /** "Continue with Google". Both unset = the button is hidden. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Sends sign-in codes through Resend. Unset = codes can't be emailed (local dev shows them on screen). */
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  store: KeyValueStore;
  /** Tradelens' own database (D1 in production). Unset = the /api/db routes answer 503. */
  db?: Sql;
  /** Image storage (R2 in production). */
  blobs?: BlobStore;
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
