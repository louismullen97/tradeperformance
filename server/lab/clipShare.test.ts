import { describe, expect, it } from 'vitest';
import { MemoryStore, type AppEnv } from '../platform/env';
import { sharedClipFile, sharedClipPage, shareClip } from './clipShare';

const env: AppEnv = { store: new MemoryStore() };
const MEDIA = '11111111-2222-3333-4444-555555555555';
const post = (body: unknown, user = 'owner') => shareClip(new Request('https://x/api/clip-share', { method: 'POST', body: JSON.stringify(body) }), env, user);

describe('shared clips', () => {
  it('give one link per clip with a Discord-readable video preview, and stop once unshared', async () => {
    const first = (await (await post({ id: 'c1', on: true, clip: { title: 'SMB <3 touch>', note: 'wait', media_id: MEDIA, ext: '.webm' } })).json()) as { path: string };
    const again = (await (await post({ id: 'c1', on: true, clip: { title: 'B', media_id: MEDIA } })).json()) as { path: string };
    expect(again.path).toBe(first.path);
    const token = first.path.slice(3);
    const html = await (await sharedClipPage(new Request(`https://t.example/c/${token}`), token, env)).text();
    expect(html).toContain(`<meta property="og:video" content="https://t.example/api/shared/clip/${token}/video">`);
    expect(html).toContain('<title>B</title>');
    // No poster was shared, so none can be fetched.
    expect((await sharedClipFile(new Request('https://x'), token, 'poster', env)).status).toBe(404);
    await post({ id: 'c1', on: false });
    expect((await sharedClipPage(new Request(`https://t.example/c/${token}`), token, env)).status).toBe(404);
  });
  it('escapes titles and needs an uploaded video', async () => {
    const r = (await (await post({ id: 'c2', on: true, clip: { title: '<script>', media_id: MEDIA } })).json()) as { path: string };
    const html = await (await sharedClipPage(new Request('https://x/c'), r.path.slice(3), env)).text();
    expect(html).not.toContain('<script>');
    expect((await post({ id: 'c3', on: true, clip: { title: 'x', media_id: null } })).status).toBe(400);
  });
});
