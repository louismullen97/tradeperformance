import { describe, expect, it } from 'vitest';
import { MemoryStore, type AppEnv } from '../platform/env';
import type { NotionClient } from './client';
import { sharedForecast, shareForecast } from './forecastShare';

const env: AppEnv = { APP_PASSWORD: 'pw', store: new MemoryStore() };
const ID = 'a'.repeat(32);
/** A Notion stand-in with one forecast page; `published` is its Published box. */
function fake(published: boolean) {
  const props: Record<string, unknown> = { Name: { type: 'title' }, Date: { type: 'date', date: { start: '2027-01-05' } }, Published: { type: 'checkbox', checkbox: published } };
  return {
    retrieveDataSource: async () => ({ properties: { Name: { name: 'Name', type: 'title' }, Date: { name: 'Date', type: 'date' }, Published: { id: 'p', name: 'Published', type: 'checkbox' } } }),
    request: async (method: string, path: string, body?: { properties?: { Published?: { checkbox: boolean } } }) => {
      if (method === 'POST') return { results: [{ id: ID, url: 'u', properties: props }] };
      if (method === 'PATCH') return void (props.Published = { type: 'checkbox', checkbox: body!.properties!.Published!.checkbox });
      if (path.startsWith('/pages/')) return { properties: props };
      return { results: [{ id: 'b', type: 'heading_2', heading_2: { rich_text: [{ plain_text: 'Pair #1) EURUSD – Long' }] } }], has_more: false };
    },
  } as unknown as NotionClient;
}

describe('published forecast links', () => {
  it('open only with the right signature and while Published is ticked', async () => {
    const client = fake(false);
    const { path } = await shareForecast(client, env, { dataSourceId: 'b'.repeat(32), date: '2027-01-05', on: true });
    const [id, sig] = path!.slice(3).split('.');
    expect(id).toBe(ID);
    expect((await sharedForecast(client, env, id, sig))?.pairs?.[0]).toMatchObject({ pair: 'EURUSD', bias: 'Long' });
    expect(await sharedForecast(client, env, id, sig.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')))).toBeNull();
    await shareForecast(client, env, { dataSourceId: 'b'.repeat(32), date: '2027-01-05', on: false });
    expect(await sharedForecast(client, env, id, sig)).toBeNull();
  });
});
