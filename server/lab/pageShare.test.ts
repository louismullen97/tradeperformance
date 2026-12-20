import { describe, expect, it } from 'vitest';
import { MemoryStore, type AppEnv } from '../platform/env';
import { sharedPageFor, sharedPageImage, sharePage } from './pageShare';

const env: AppEnv = { store: new MemoryStore() };
const IMG = '11111111-2222-3333-4444-555555555555';
const post = (body: unknown, user = 'owner') => sharePage(new Request('https://x/api/page-share', { method: 'POST', body: JSON.stringify(body) }), env, user);
const page = (title: string) => ({ title, type: 'Webinar', day: '2027-01-05', doc: [{ type: 'image', props: { url: `/api/db/images/${IMG}` } }] });

describe('published Lab pages', () => {
  it('keep one link per page, point photos at the public copy, and stop working once unpublished', async () => {
    const first = (await (await post({ id: 'p1', on: true, page: page('A') })).json()) as { path: string };
    const again = (await (await post({ id: 'p1', on: true, page: page('B') })).json()) as { path: string };
    expect(again.path).toBe(first.path);
    const token = first.path.slice(3);
    const shared = await sharedPageFor(token, env);
    expect(shared?.title).toBe('B');
    expect(JSON.stringify(shared?.doc)).toContain(`/api/shared/page/${token}/img/${IMG}`);
    // Only photos the page lists can be fetched through its link.
    expect((await sharedPageImage(new Request('https://x'), token, '99999999-2222-3333-4444-555555555555', env)).status).toBe(404);
    await post({ id: 'p1', on: false });
    expect(await sharedPageFor(token, env)).toBeNull();
  });
  it("keeps each account's pages apart", async () => {
    const a = (await (await post({ id: 'same', on: true, page: page('A') }, 'u1')).json()) as { path: string };
    const b = (await (await post({ id: 'same', on: true, page: page('B') }, 'u2')).json()) as { path: string };
    expect(a.path).not.toBe(b.path);
  });
});
