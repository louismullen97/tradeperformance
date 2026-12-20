import { embedInfo, saveEmbedConfig, serveWidget } from './embed/embed';
import { handleNewsApi } from './news/handler';
import { handleNotionApi } from './notion/handler';
import { NotionClient } from './notion/client';
import { sharedForecast, shareForecast } from './notion/forecastShare';
import { dayShareStatus, sharedDayFor, shareDay } from './review/dayShare';
import { pageShareStatus, sharedPageFor, sharedPageImage, sharePage } from './lab/pageShare';
import { clipShareStatus, shareClip, sharedClipFile } from './lab/clipShare';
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
 *   GET  /api/shared/forecast/:id.:sig    a published forecast, public while ticked Published
 *   GET  /api/shared/day/:token           a published daily review, public until unpublished
 *   everything else                       needs the login (when APP_PASSWORD is set)
 *   /api/notion/*                         Notion proxy (see notion/handler.ts), owner only
 *   /api/db/*                             Tradelens' own database (see db/handler.ts)
 *   GET  /api/news                        economic calendar
 *   POST /api/embed-config, GET /api/embed-info
 *   POST /api/forecast-share              publish / unpublish a day's forecast
 *   GET/POST /api/day-share               a daily review's link; publish / update / unpublish it
 */
/** Red news for a published page: the day either side too, so the visitor's own time zone can place each event. */
async function newsAround(date: string, env: AppEnv) {
  const day = (n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);
  return (await handleNewsApi(new Request(`https://x/api/news?from=${day(-1)}&to=${day(1)}`), env.store)).json().catch(() => ({}));
}

export async function handleApi(request: Request, env: AppEnv): Promise<Response> {
  const { pathname } = new URL(request.url);
  try {
    if (pathname === '/api/login' && request.method === 'POST') return await login(request, env);
    if (pathname === '/api/logout' && request.method === 'POST') return logout();
    if (pathname.startsWith('/api/auth/')) return await handleAuthApi(request, pathname.slice('/api/auth'.length), env);
    const widget = /^\/api\/embed\/(month|equity|missed)\/?$/.exec(pathname);
    if (widget && request.method === 'GET') return await serveWidget(request, widget[1], env);
    const shared = /^\/api\/shared\/forecast\/([0-9a-f]{32})\.([\w-]{20,64})$/.exec(pathname);
    if (shared && request.method === 'GET') {
      const fc = env.NOTION_TOKEN ? await sharedForecast(new NotionClient({ token: env.NOTION_TOKEN }), env, shared[1], shared[2]) : null;
      if (!fc) return json(404, { error: { code: 'not_found', message: 'This forecast is no longer published.' } });
      return json(200, { ...fc, news: await newsAround(fc.date, env) }, { 'Cache-Control': 'no-store' });
    }
    const sharedDay = /^\/api\/shared\/day\/([0-9a-f]{32})$/.exec(pathname);
    if (sharedDay && request.method === 'GET') {
      const day = await sharedDayFor(sharedDay[1], env);
      if (!day) return json(404, { error: { code: 'not_found', message: 'This review is no longer published.' } });
      return json(200, { ...day, news: await newsAround(day.date, env) }, { 'Cache-Control': 'no-store' });
    }

    const sharedPage = /^\/api\/shared\/page\/([0-9a-f]{32})(?:\/img\/([0-9a-f-]{36}))?$/.exec(pathname);
    if (sharedPage && request.method === 'GET') {
      if (sharedPage[2]) return await sharedPageImage(request, sharedPage[1], sharedPage[2], env);
      const page = await sharedPageFor(sharedPage[1], env);
      if (!page) return json(404, { error: { code: 'not_found', message: 'This page is no longer published.' } });
      return json(200, page, { 'Cache-Control': 'no-store' });
    }

    const sharedClip = /^\/api\/shared\/clip\/([0-9a-f]{32})\/(video|poster)$/.exec(pathname);
    if (sharedClip && request.method === 'GET') return await sharedClipFile(request, sharedClip[1], sharedClip[2] as 'video' | 'poster', env);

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
    if (pathname === '/api/clip-share') return request.method === 'POST' ? await shareClip(request, env, viewer.id) : await clipShareStatus(request, env, viewer.id);
    if (pathname === '/api/page-share') return request.method === 'POST' ? await sharePage(request, env, viewer.id) : await pageShareStatus(request, env, viewer.id);
    if (pathname.startsWith('/api/db/')) return await handleDbApi(request, pathname.slice('/api/db'.length), env.db, env.blobs, viewer.id);
    if (pathname === '/api/news' && request.method === 'GET') return await handleNewsApi(request, env.store);
    // The site's Notion and its embed settings belong to the owner; other accounts keep their data in the database.
    if (!viewer.owner) return json(403, { error: { code: 'owner_only', message: 'Only the site owner can use this.' } });

    if (pathname.startsWith('/api/notion')) return await handleNotionApi(request, pathname.slice('/api/notion'.length), { token: env.NOTION_TOKEN });
    if (pathname === '/api/embed-config' && request.method === 'POST') return await saveEmbedConfig(request, env);
    if (pathname === '/api/embed-info' && request.method === 'GET') return embedInfo(env);
    if (pathname === '/api/day-share') return request.method === 'POST' ? await shareDay(request, env) : await dayShareStatus(request, env);
    if (pathname === '/api/forecast-share' && request.method === 'POST') {
      const b = (await request.json().catch(() => null)) as { dataSourceId?: string; date?: string; on?: boolean } | null;
      if (!/^[0-9a-fA-F-]{32,36}$/.test(b?.dataSourceId ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(b?.date ?? '') || typeof b?.on !== 'boolean') return json(400, { error: { code: 'bad_request', message: 'Expected { dataSourceId, date, on }.' } });
      if (!env.NOTION_TOKEN) return json(503, { error: { code: 'unconfigured', message: 'NOTION_TOKEN is not set on the server.' } });
      return json(200, await shareForecast(new NotionClient({ token: env.NOTION_TOKEN }), env, { dataSourceId: b!.dataSourceId!, date: b!.date!, on: b!.on! }));
    }
    return json(404, { error: { code: 'not_found', message: `No route ${pathname}` } });
  } catch (e) {
    return json(500, { error: { code: 'internal', message: e instanceof Error ? e.message : 'Unexpected error' } });
  }
}
