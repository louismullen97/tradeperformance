import { handleApi } from '../app';
import { isAuthenticated, isPublicPath, loginPage } from './auth';
import { MemoryStore, type AppEnv, type KeyValueStore } from './env';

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
  /** Optional KV namespace. Without it, storage lasts only as long as the running instance. */
  TRADELENS_KV?: { get(key: string): Promise<string | null>; put(key: string, value: string): Promise<void> };
}

const memory = new MemoryStore();

function storeFor(kv: CloudflareEnv['TRADELENS_KV']): KeyValueStore {
  if (!kv) return memory;
  return { get: (k) => kv.get(k), put: (k, v) => kv.put(k, v) };
}

export async function handleEdge(request: Request, cf: CloudflareEnv, serveStatic: () => Promise<Response>): Promise<Response> {
  const env: AppEnv = {
    NOTION_TOKEN: cf.NOTION_TOKEN || undefined,
    APP_PASSWORD: cf.APP_PASSWORD || undefined,
    EMBED_TOKEN: cf.EMBED_TOKEN || undefined,
    store: storeFor(cf.TRADELENS_KV),
  };
  const { pathname } = new URL(request.url);
  if (pathname.startsWith('/api/')) return handleApi(request, env);
  const authed = await isAuthenticated(request, env);
  if (pathname === '/login') return authed ? Response.redirect(new URL('/', request.url).toString(), 302) : loginPage();
  if (!authed && !isPublicPath(pathname)) return loginPage();
  return serveStatic();
}
