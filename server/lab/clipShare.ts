import { handleDbApi } from '../db/handler';
import { json, type AppEnv } from '../platform/env';

/**
 * Shared clips: a link (/c/<random id>) to one clip, on its own, for Discord and the like. The page at that link is
 * plain HTML with the video in its preview tags, so Discord shows it playable in the chat. Turning sharing off
 * clears the link. Only the clip's own video and poster can be fetched through it.
 */
interface Saved {
  user: string;
  title: string;
  note: string;
  media: string;
  poster: string | null;
  type: string;
}

const keyOf = (token: string) => `clip-share:${token}`;
const idKey = (user: string, id: string) => `clip-share-id:${user}:${id}`;
const ID = /^[\w-]{1,80}$/;
const MEDIA = /^[0-9a-f-]{36}$/;

/** GET /api/clip-share?id= → the clip's link while it's shared. */
export async function clipShareStatus(request: Request, env: AppEnv, user: string): Promise<Response> {
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!ID.test(id)) return json(400, { error: { code: 'bad_request', message: 'Expected ?id=.' } });
  const token = await env.store.get(idKey(user, id));
  return json(200, token ? { path: `/c/${token}` } : {});
}

/** POST /api/clip-share { id, on, clip: { title, note, media_id, poster_id, ext } } → shares (or updates) it, or stops. */
export async function shareClip(request: Request, env: AppEnv, user: string): Promise<Response> {
  const b = JSON.parse((await request.text()) || 'null') as { id?: string; on?: boolean; clip?: { title?: string; note?: string; media_id?: string; poster_id?: string | null; ext?: string } } | null;
  if (!ID.test(b?.id ?? '') || typeof b?.on !== 'boolean' || (b.on && !MEDIA.test(b.clip?.media_id ?? ''))) return json(400, { error: { code: 'bad_request', message: 'Expected { id, on, clip } with an uploaded video.' } });
  const old = await env.store.get(idKey(user, b.id!));
  if (!b.on) {
    if (old) await env.store.put(keyOf(old), '');
    await env.store.put(idKey(user, b.id!), '');
    return json(200, {});
  }
  const c = b.clip!;
  const token = old || [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const saved: Saved = { user, title: String(c.title ?? '').slice(0, 120) || 'Clip', note: String(c.note ?? '').slice(0, 300), media: c.media_id!, poster: c.poster_id && MEDIA.test(c.poster_id) ? c.poster_id : null, type: c.ext === '.mp4' ? 'video/mp4' : 'video/webm' };
  await env.store.put(keyOf(token), JSON.stringify(saved));
  await env.store.put(idKey(user, b.id!), token);
  return json(200, { path: `/c/${token}` });
}

const load = async (token: string, env: AppEnv): Promise<Saved | null> => {
  const s = await env.store.get(keyOf(token));
  return s ? (JSON.parse(s) as Saved) : null;
};

/** GET /api/shared/clip/<token>/video|poster: the shared clip's own files only (ranges pass through, so it streams). */
export async function sharedClipFile(request: Request, token: string, which: 'video' | 'poster', env: AppEnv): Promise<Response> {
  const s = await load(token, env);
  const id = which === 'video' ? s?.media : s?.poster;
  if (!s || !id) return json(404, { error: { code: 'not_found', message: 'This clip is no longer shared.' } });
  return handleDbApi(request, `/images/${id}`, env.db, env.blobs, s.user);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The page at /c/<token>: the video, its title and note, and the preview tags Discord reads. */
export async function sharedClipPage(request: Request, token: string, env: AppEnv): Promise<Response> {
  const s = await load(token, env);
  if (!s) return new Response('<!doctype html><meta charset="utf-8"><title>Clip not shared</title><p style="font-family:system-ui;padding:2rem">This clip is no longer shared.</p>', { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  const base = new URL(request.url).origin;
  const video = `${base}/api/shared/clip/${token}/video`;
  const poster = s.poster ? `${base}/api/shared/clip/${token}/poster` : null;
  const t = esc(s.title);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t}</title>
<meta property="og:site_name" content="Taurus"><meta property="og:title" content="${t}"><meta property="og:description" content="${esc(s.note)}">
<meta property="og:type" content="video.other"><meta property="og:url" content="${base}/c/${token}">
<meta property="og:video" content="${video}"><meta property="og:video:secure_url" content="${video}"><meta property="og:video:type" content="${s.type}"><meta property="og:video:width" content="1280"><meta property="og:video:height" content="720">
${poster ? `<meta property="og:image" content="${poster}">` : ''}<meta name="twitter:card" content="player"><meta name="theme-color" content="#18181b">
<style>body{margin:0;background:#111;color:#eee;font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}main{width:min(960px,100% - 32px);display:grid;gap:12px;padding:24px 0}video{width:100%;border-radius:12px;background:#000}h1{font-size:1.3rem;margin:0}p{margin:0;color:#aaa}</style></head>
<body><main><video src="${video}" ${poster ? `poster="${poster}"` : ''} controls playsinline preload="metadata"></video><h1>${t}</h1>${s.note ? `<p>${esc(s.note)}</p>` : ''}</main></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
