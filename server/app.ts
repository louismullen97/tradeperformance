import { embedInfo, saveEmbedConfig, serveWidget } from './embed/embed';
import { handleNewsApi } from './news/handler';
import { handleNotionApi } from './notion/handler';
import { handleDbApi } from './db/handler';
import { login, logout, viewerOf } from './platform/auth';
import { handleAuthApi } from './platform/accounts';
import { deleteAccount } from './db/handler';
import { migrate } from './db/sql';
import { json, type AppEnv } from './platform/env';

/**
 * Every /api route, in one place. Used by Cloudflare Pages Functions in
 * production and by the Vite dev server locally.
 *
 *   POST /api/login, /api/logout          public
 *   /api/auth/*                           account sign-in, public (see platform/accounts.ts)
 *   GET  /api/me, POST /api/me/delete     who is signed in; delete my account
 *   GET  /api/embed/:widget?t=TOKEN       public with the embed secret
 *   everything else                       needs the login (when APP_PASSWORD is set)
 *   /api/notion/*                         Notion proxy (see notion/handler.ts), owner only
 *   /api/db/*                             Tradelens' own database (see db/handler.ts)
 *   GET  /api/news                        economic calendar
 *   POST /api/embed-config, GET /api/embed-info
 */
export async function handleApi(request: Request, env: AppEnv): Promise<Response> {
  const { pathname } = new URL(request.url);
  try {
    if (pathname === '/api/login' && request.method === 'POST') return await login(request, env);
    if (pathname === '/api/logout' && request.method === 'POST') return logout();
    if (pathname.startsWith('/api/auth/')) return await handleAuthApi(request, pathname.slice('/api/auth'.length), env);
    const widget = /^\/api\/embed\/(month|equity|missed)\/?$/.exec(pathname);
    if (widget && request.method === 'GET') return await serveWidget(request, widget[1], env);

    const viewer = await viewerOf(request, env);
    if (!viewer) return json(401, { error: { code: 'auth', message: 'Please sign in again.' } });

    if (pathname === '/api/me' && request.method === 'GET') {
      if (env.db) await migrate(env.db);
      const [user] = env.db ? await env.db.all<{ email: string | null; name: string | null }>('SELECT email, name FROM users WHERE id = ?', [viewer.id]) : [];
      return json(200, { id: viewer.id, owner: viewer.owner, email: user?.email ?? null, name: user?.name ?? null });
    }
    if (pathname === '/api/me/delete' && request.method === 'POST') {
      if (viewer.owner || !env.db) return json(403, { error: { code: 'forbidden', message: "The owner's account can't be deleted from the app." } });
      await deleteAccount(env.db, viewer.id);
      return logout();
    }
    if (pathname.startsWith('/api/db/')) return await handleDbApi(request, pathname.slice('/api/db'.length), env.db, env.blobs, viewer.id);
    if (pathname === '/api/news' && request.method === 'GET') return await handleNewsApi(request, env.store);
    // The site's Notion and its embed settings belong to the owner; other accounts keep their data in the database.
    if (!viewer.owner) return json(403, { error: { code: 'owner_only', message: 'Only the site owner can use this.' } });

    if (pathname.startsWith('/api/notion')) return await handleNotionApi(request, pathname.slice('/api/notion'.length), { token: env.NOTION_TOKEN });
    if (pathname === '/api/embed-config' && request.method === 'POST') return await saveEmbedConfig(request, env);
    if (pathname === '/api/embed-info' && request.method === 'GET') return embedInfo(env);
    return json(404, { error: { code: 'not_found', message: `No route ${pathname}` } });
  } catch (e) {
    return json(500, { error: { code: 'internal', message: e instanceof Error ? e.message : 'Unexpected error' } });
  }
}
