import { describe, expect, it } from 'vitest';
import { NotionClient } from './client';
import { trashTradePage } from './trade';

describe('trashTradePage', () => {
  const run = (parent: string) => {
    const calls: string[] = [];
    const impl = (async (input: URL, init: RequestInit) => {
      calls.push(`${init.method} ${new URL(input).pathname.replace('/v1', '')} ${init.body ?? ''}`.trim());
      return new Response(JSON.stringify({ id: 'pg', parent: { data_source_id: parent } }));
    }) as unknown as typeof fetch;
    const client = new NotionClient({ token: 's', fetchImpl: impl, minIntervalMs: 0, sleep: async () => {} });
    return { calls, done: trashTradePage(client, 'aaaabbbbccccddddeeeeffff00001111', 'pg') };
  };
  it('trashes a page of the given database, ignoring dashes in ids', async () => {
    const { calls, done } = run('aaaabbbb-cccc-dddd-eeee-ffff00001111');
    await done;
    expect(calls).toEqual(['GET /pages/pg', 'PATCH /pages/pg {"in_trash":true}']);
  });
  it("refuses a page from another database", async () => {
    const { calls, done } = run('99999999-cccc-dddd-eeee-ffff00001111');
    await expect(done).rejects.toThrow('not in this database');
    expect(calls).toEqual(['GET /pages/pg']);
  });
});
