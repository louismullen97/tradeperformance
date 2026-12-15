import { describe, expect, it } from 'vitest';
import { MemoryStore, type AppEnv } from '../platform/env';
import { sharedDayFor, shareDay } from './dayShare';

const env: AppEnv = { store: new MemoryStore() };
const post = (body: unknown) => shareDay(new Request('https://x/api/day-share', { method: 'POST', body: JSON.stringify(body) }), env);
const day = (netR: number) => ({ date: '2027-01-05', netR, count: 1, won: 1, performanceScore: 8, flowScore: null, forecast: [] });

describe('published daily reviews', () => {
  it('keep one link per day, update in place, and stop working once unpublished', async () => {
    const first = (await (await post({ date: '2027-01-05', on: true, day: day(2) })).json()) as { path: string };
    const again = (await (await post({ date: '2027-01-05', on: true, day: day(3) })).json()) as { path: string };
    expect(again.path).toBe(first.path);
    const token = first.path.slice(3);
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    expect((await sharedDayFor(token, env))?.netR).toBe(3);
    await post({ date: '2027-01-05', on: false });
    expect(await sharedDayFor(token, env)).toBeNull();
  });
  it('refuses a snapshot for another day', async () => {
    expect((await post({ date: '2027-01-06', on: true, day: day(1) })).status).toBe(400);
  });
});
