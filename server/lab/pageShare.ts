import { handleDbApi } from '../db/handler';
import { json, type AppEnv } from '../platform/env';

/**
 * Published Lab pages: a snapshot saved when you press Publish, at /p/<random id>, like a published day.
 * Photos in the page stay in the image store; the snapshot lists them so a visitor can load those and no others.
 * Unpublishing clears it, so the link stops working.
 */
export interface SharedPage {
  title: string;
  type: string | null;
  day: string;
  doc: unknown[];
}
interface Saved {
  user: string;
  images: string[];
  page: SharedPage;
}

const MAX_BYTES = 4_000_000; // photos kept inside the page (no image store) travel in the doc
const keyOf = (token: string) => `page-share:${token}`;
const idKey = (user: string, id: string) => `page-share-id:${user}:${id}`;
const IMAGE = /\/api\/db\/images\/([0-9a-f-]{36})/g;
const ID = /^[\w-]{1,80}$/;

/** GET /api/page-share?id= → the page's link while it's published. */
export async function pageShareStatus(request: Request, env: AppEnv, user: string): Promise<Response> {
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!ID.test(id)) return json(400, { error: { code: 'bad_request', message: 'Expected ?id=.' } });
  const token = await env.store.get(idKey(user, id));
  return json(200, token ? { path: `/p/${token}` } : {});
}

/** POST /api/page-share { id, on, page } → publishes (or updates) the snapshot, or unpublishes it. */
export async function sharePage(request: Request, env: AppEnv, user: string): Promise<Response> {
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return json(413, { error: { code: 'too_large', message: 'This page is too big to publish. Photos saved inside the page take a lot of room.' } });
  const b = JSON.parse(raw || 'null') as { id?: string; on?: boolean; page?: SharedPage } | null;
  if (!ID.test(b?.id ?? '') || typeof b?.on !== 'boolean' || (b.on && !Array.isArray(b.page?.doc))) return json(400, { error: { code: 'bad_request', message: 'Expected { id, on, page }.' } });
  const old = await env.store.get(idKey(user, b.id!));
  if (!b.on) {
    if (old) await env.store.put(keyOf(old), '');
    await env.store.put(idKey(user, b.id!), '');
    return json(200, {});
  }
  const token = old || [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const images: string[] = [];
  const doc = JSON.parse(
    JSON.stringify(b.page!.doc).replace(IMAGE, (_, id: string) => {
      images.push(id);
      return `/api/shared/page/${token}/img/${id}`;
    }),
  ) as unknown[];
  const page: SharedPage = { title: String(b.page!.title ?? '').slice(0, 120), type: b.page!.type ? String(b.page!.type).slice(0, 40) : null, day: String(b.page!.day ?? ''), doc };
  await env.store.put(keyOf(token), JSON.stringify({ user, images, page } satisfies Saved));
  await env.store.put(idKey(user, b.id!), token);
  return json(200, { path: `/p/${token}` });
}

const load = async (token: string, env: AppEnv): Promise<Saved | null> => {
  const saved = await env.store.get(keyOf(token));
  return saved ? (JSON.parse(saved) as Saved) : null;
};

/** The published page for a visitor; null once unpublished. */
export const sharedPageFor = async (token: string, env: AppEnv) => (await load(token, env))?.page ?? null;

/** A photo from a published page, only if that page lists it. */
export async function sharedPageImage(request: Request, token: string, id: string, env: AppEnv): Promise<Response> {
  const saved = await load(token, env);
  if (!saved?.images.includes(id)) return json(404, { error: { code: 'not_found', message: 'No such image.' } });
  return handleDbApi(request, `/images/${id}`, env.db, env.blobs, saved.user);
}
