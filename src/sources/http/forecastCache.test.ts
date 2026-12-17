import { afterEach, expect, it, vi } from 'vitest';
import { notionForecasts } from './forecasts';
import type { DataSourceConnector } from '../../domain/source/types';

afterEach(() => vi.unstubAllGlobals());

it('remembers each day read, empty days too, and forgets a day once it is saved', async () => {
  const fc = { id: 'p', date: '2026-12-17', pairs: [] };
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === 'POST' ? { url: 'u' } : [fc]), { status: 200 })));
  const store = notionForecasts('/api/notion', { listDatasets: async () => [{ id: 'ds', name: 'Daily Forecast' }] } as unknown as DataSourceConnector);
  expect(store.cached!('2026-12-17')).toBeUndefined();
  await store.list('2026-12-15', '2026-12-18', true);
  expect(store.cached!('2026-12-17')).toEqual(fc);
  expect(store.cached!('2026-12-16')).toBeNull();
  expect(store.cached!('2026-12-19')).toBeUndefined();
  await store.save('2026-12-17', []);
  expect(store.cached!('2026-12-17')).toBeUndefined();
});
