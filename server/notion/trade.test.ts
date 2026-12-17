import { describe, expect, it } from 'vitest';
import { NotionClient } from './client';
import { removeTagColumn, trashTradePage } from './trade';

describe('trashTradePage', () => {
  const run = (parent: string, extra: Record<string, unknown> = {}) => {
    const calls: string[] = [];
    const impl = (async (input: URL, init: RequestInit) => {
      calls.push(`${init.method} ${new URL(input).pathname.replace('/v1', '')} ${init.body ?? ''}`.trim());
      return new Response(JSON.stringify({ id: 'pg', parent: { data_source_id: parent }, ...extra }));
    }) as unknown as typeof fetch;
    const client = new NotionClient({ token: 's', fetchImpl: impl, minIntervalMs: 0, sleep: async () => {} });
    return { calls, done: trashTradePage(client, 'aaaabbbbccccddddeeeeffff00001111', 'pg') };
  };
  it('trashes a page of the given database, ignoring dashes in ids', async () => {
    const { calls, done } = run('aaaabbbb-cccc-dddd-eeee-ffff00001111');
    await done;
    expect(calls).toEqual(['GET /pages/pg', 'PATCH /pages/pg {"in_trash":true}']);
  });
  it('treats a page already in the trash as deleted instead of failing', async () => {
    const { calls, done } = run('aaaabbbb-cccc-dddd-eeee-ffff00001111', { in_trash: true });
    await expect(done).resolves.toEqual({ id: 'pg' });
    expect(calls).toEqual(['GET /pages/pg']);
  });
  it("refuses a page from another database", async () => {
    const { calls, done } = run('99999999-cccc-dddd-eeee-ffff00001111');
    await expect(done).rejects.toThrow('not in this database');
    expect(calls).toEqual(['GET /pages/pg']);
  });
});

describe('removeTagColumn', () => {
  const run = (used: boolean, type = 'multi_select') => {
    const calls: string[] = [];
    const impl = (async (input: URL, init: RequestInit) => {
      const path = new URL(input).pathname.replace('/v1', '');
      calls.push(`${init.method} ${path}`);
      if (path.endsWith('/query')) return new Response(JSON.stringify({ results: used ? [{}] : [] }));
      return new Response(JSON.stringify({ id: 'ds', properties: { RRE: { id: 'p1', name: 'RRE', type, multi_select: { options: [] } } } }));
    }) as unknown as typeof fetch;
    const client = new NotionClient({ token: 's', fetchImpl: impl, minIntervalMs: 0, sleep: async () => {} });
    return { calls, done: removeTagColumn(client, 'ds', 'p1') };
  };
  it('removes an unused tag category', async () => {
    const { calls, done } = run(false);
    await done;
    expect(calls.at(-1)).toBe('PATCH /data_sources/ds');
  });
  it('keeps a category any trade has tags in', async () => {
    const { calls, done } = run(true);
    await expect(done).rejects.toThrow('Clear them first');
    expect(calls.some((c) => c.startsWith('PATCH'))).toBe(false);
  });
  it('refuses anything but a tag column', async () => {
    const { calls, done } = run(false, 'select');
    await expect(done).rejects.toThrow('Only a tag category');
    expect(calls.some((c) => c.startsWith('PATCH'))).toBe(false);
  });
});
