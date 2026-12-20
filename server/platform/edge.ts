import { handleApi } from '../app';
import { isAuthenticated, isPublicPath, loginPage } from './auth';
import { sharedClipPage } from '../lab/clipShare';
import { MemoryStore, type AppEnv, type KeyValueStore } from './env';
import { d1Sql, type D1Like, type Sql } from '../db/sql';
import type { BlobStore } from '../db/handler';

/**
 * Shared Cloudflare entry logic, used by both the Worker (worker/index.ts) and
 * Pages Functions (functions/_middleware.ts):
 *   /api/*        → the API router
 *   app pages     → sign-in page until the password is entered
 *   /embed, assets → served as-is (widgets are protected by their secret token)
 */
export interface CloudflareEnv {
  NOTION_TOKEN?: string;
  APP_PASSWORD?: string;
  EMBED_TOKEN?: string;
  SESSION_SECRET?: string;
  INVITE_EMAILS?: string;
  OWNER_EMAIL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  /** Optional KV namespace. Without it, storage lasts only as long as the running instance. */
  TRADELENS_KV?: { get(key: string): Promise<string | null>; put(key: string, value: string): Promise<void> };
  /** Optional D1 database. Without it the /api/db routes answer 503 and the app keeps using Notion. */
  DB?: D1Like;
  /** Optional R2 bucket for images and nightly backups. */
  IMAGES?: R2Like;
}

/** The subset of Cloudflare's R2Bucket used here. */
export interface R2Like {
  put(key: string, value: ArrayBuffer | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string, options?: { range?: { offset: number; length: number } }): Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string } } | null>;
}

const sqls = new WeakMap<D1Like, Sql>();
/** One Sql per D1 binding, so migrations are checked once per Worker instance. */
export function sqlFor(db: D1Like | undefined): Sql | undefined {
  if (!db) return undefined;
  if (!sqls.has(db)) sqls.set(db, d1Sql(db));
  return sqls.get(db);
}

export function blobsFor(r2: R2Like | undefined): BlobStore | undefined {
  if (!r2) return undefined;
  return {
    put: async (key, data, contentType) => void (await r2.put(key, data, { httpMetadata: { contentType } })),
    get: async (key, range) => {
      const obj = await r2.get(key, range ? { range } : undefined);
      return obj ? { body: obj.body, contentType: obj.httpMetadata?.contentType ?? 'application/octet-stream' } : null;
    },
  };
}

const memory = new MemoryStore();

function storeFor(kv: CloudflareEnv['TRADELENS_KV']): KeyValueStore {
  if (!kv) return memory;
  return { get: (k) => kv.get(k), put: (k, v) => kv.put(k, v) };
}

export async function handleEdge(request: Request, cf: CloudflareEnv, serveStatic: (req?: Request) => Promise<Response>): Promise<Response> {
  const env: AppEnv = {
    NOTION_TOKEN: cf.NOTION_TOKEN || undefined,
    APP_PASSWORD: cf.APP_PASSWORD || undefined,
    EMBED_TOKEN: cf.EMBED_TOKEN || undefined,
    SESSION_SECRET: cf.SESSION_SECRET || undefined,
    INVITE_EMAILS: cf.INVITE_EMAILS || undefined,
    OWNER_EMAIL: cf.OWNER_EMAIL || undefined,
    GOOGLE_CLIENT_ID: cf.GOOGLE_CLIENT_ID || undefined,
    GOOGLE_CLIENT_SECRET: cf.GOOGLE_CLIENT_SECRET || undefined,
    RESEND_API_KEY: cf.RESEND_API_KEY || undefined,
    MAIL_FROM: cf.MAIL_FROM || undefined,
    store: storeFor(cf.TRADELENS_KV),
    db: sqlFor(cf.DB),
    blobs: blobsFor(cf.IMAGES),
  };
  const { pathname } = new URL(request.url);
  if (pathname.startsWith('/api/')) return handleApi(request, env);
  // A shared clip is a small page of its own (not the app), so Discord can read its video preview.
  const clip = /^\/c\/([0-9a-f]{32})$/.exec(pathname);
  if (clip) return sharedClipPage(request, clip[1], env);
  const authed = await isAuthenticated(request, env);
  if (pathname === '/login') return authed ? Response.redirect(new URL('/', request.url).toString(), 302) : loginPage(env);
  if (!authed && !isPublicPath(pathname)) return loginPage(env);
  // A published forecast (/f/…) daily review (/d/…) or Lab page (/p/…) is the app's own page, which shows just that.
  if (pathname.startsWith('/f/') || pathname.startsWith('/d/') || pathname.startsWith('/p/')) return serveStatic(new Request(new URL('/', request.url), request));
  return serveStatic();
}
