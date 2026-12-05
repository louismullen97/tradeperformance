import { handleApi } from '../server/app';
import { isAuthenticated, isPublicPath, loginPage } from '../server/platform/auth';
import { MemoryStore, type AppEnv, type KeyValueStore } from '../server/platform/env';

/**
 * Cloudflare Pages entry point. Runs before every request:
 *   /api/*        → the shared API router
 *   app pages     → sign-in page until the password is entered
 *   /embed.html, assets → served as-is (embeds are protected by their secret token)
 *
 * Settings (Pages → Settings → Variables and Secrets / Bindings):
 *   NOTION_TOKEN, APP_PASSWORD, EMBED_TOKEN (secrets) and a KV binding TRADELENS_KV.
 */
interface Env {
  NOTION_TOKEN?: string;
  APP_PASSWORD?: string;
  EMBED_TOKEN?: string;
  TRADELENS_KV?: KVNamespace;
}

// Without a KV binding, fall back to memory (works, but forgets between requests).
const memory = new MemoryStore();

function storeFor(kv: KVNamespace | undefined): KeyValueStore {
  if (!kv) return memory;
  return { get: (k) => kv.get(k), put: (k, v) => kv.put(k, v) };
}

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const env: AppEnv = {
    NOTION_TOKEN: ctx.env.NOTION_TOKEN || undefined,
    APP_PASSWORD: ctx.env.APP_PASSWORD || undefined,
    EMBED_TOKEN: ctx.env.EMBED_TOKEN || undefined,
    store: storeFor(ctx.env.TRADELENS_KV),
  };
  const { pathname } = new URL(ctx.request.url);
  if (pathname.startsWith('/api/')) return handleApi(ctx.request, env);
  const authed = await isAuthenticated(ctx.request, env);
  if (pathname === '/login') return authed ? Response.redirect(new URL('/', ctx.request.url).toString(), 302) : loginPage();
  if (!authed && !isPublicPath(pathname)) return loginPage();
  return ctx.next();
};
