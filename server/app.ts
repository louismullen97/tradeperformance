import { embedInfo, saveEmbedConfig, serveWidget } from './embed/embed';
import { handleNewsApi } from './news/handler';
import { handleNotionApi } from './notion/handler';
import { handleDbApi } from './db/handler';
import { isAuthenticated, login, logout } from './platform/auth';
import { json, type AppEnv } from './platform/env';

/**
 * Every /api route, in one place. Used by Cloudflare Pages Functions in
 * production and by the Vite dev server locally.
 *
 *   POST /api/login, /api/logout          public
 *   GET  /api/embed/:widget?t=TOKEN       public with the embed secret
 *   everything else                       needs the login (when APP_PASSWORD is set)
 *   /api/notion/*                         Notion proxy (see notion/handler.ts)
 *   /api/db/*                             Tradelens' own database (see db/handler.ts)
 *   GET  /api/news                        economic calendar
 *   POST /api/embed-config, GET /api/embed-info
 */
export async function handleApi(request: Request, env: AppEnv): Promise<Response> {
  const { pathname } = new URL(request.url);
  try {
    if (pathname === '/api/login' && request.method === 'POST') return await login(request, env);
    if (pathname === '/api/logout' && request.method === 'POST') return logout();
    const widget = /^\/api\/embed\/(month|equity|missed)\/?$/.exec(pathname);
    if (widget && request.method === 'GET') return await serveWidget(request, widget[1], env);

    if (!(await isAuthenticated(request, env))) return json(401, { error: { code: 'auth', message: 'Please sign in again.' } });

    if (pathname.startsWith('/api/notion')) return await handleNotionApi(request, pathname.slice('/api/notion'.length), { token: env.NOTION_TOKEN });
    if (pathname.startsWith('/api/db/')) return await handleDbApi(request, pathname.slice('/api/db'.length), env.db, env.blobs);
    if (pathname === '/api/news' && request.method === 'GET') return await handleNewsApi(request, env.store);
    if (pathname === '/api/embed-config' && request.method === 'POST') return await saveEmbedConfig(request, env);
    if (pathname === '/api/embed-info' && request.method === 'GET') return embedInfo(env);
    return json(404, { error: { code: 'not_found', message: `No route ${pathname}` } });
  } catch (e) {
    return json(500, { error: { code: 'internal', message: e instanceof Error ? e.message : 'Unexpected error' } });
  }
}
