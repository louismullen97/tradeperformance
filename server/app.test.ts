import { describe, expect, it } from 'vitest';
import { equityWidget, missedWidget, monthWidget } from '../src/domain/embed/widgets';
import type { StandardTrade } from '../src/domain/trades/types';
import { handleApi } from './app';
import { MemoryStore, type AppEnv } from './platform/env';

const env = (extra: Partial<AppEnv> = {}): AppEnv => ({ APP_PASSWORD: 'correct horse', EMBED_TOKEN: 'secret-embed-token', store: new MemoryStore(), ...extra });
const req = (path: string, init: RequestInit = {}) => new Request(`https://tradelens.example${path}`, init);

describe('API protection', () => {
  it('rejects API calls without a session', async () => {
    const res = await handleApi(req('/api/notion/status'), env());
    expect(res.status).toBe(401);
  });
  it('signs in with the right password and accepts the cookie', async () => {
    const e = env();
    expect((await handleApi(req('/api/login', { method: 'POST', body: JSON.stringify({ password: 'nope' }) }), e)).status).toBe(401);
    const ok = await handleApi(req('/api/login', { method: 'POST', body: JSON.stringify({ password: 'correct horse' }) }), e);
    expect(ok.status).toBe(200);
    const cookie = ok.headers.get('Set-Cookie')!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    const session = cookie.split(';')[0];
    const res = await handleApi(req('/api/notion/status', { headers: { Cookie: session } }), e);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ mode: 'unconfigured' });
    // A tampered cookie is refused.
    const forged = session.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    expect((await handleApi(req('/api/notion/status', { headers: { Cookie: forged } }), e)).status).toBe(401);
  });
  it('needs no login when no password is set (local dev)', async () => {
    expect((await handleApi(req('/api/notion/status'), env({ APP_PASSWORD: undefined }))).status).toBe(200);
  });
  it('serves widgets only with the embed token', async () => {
    expect((await handleApi(req('/api/embed/month?t=wrong'), env())).status).toBe(404);
    const res = await handleApi(req('/api/embed/month?t=secret-embed-token'), env());
    expect(res.status).toBe(409); // right token, but no journal configured yet
  });
  it('stores the embed config behind the login', async () => {
    const e = env({ APP_PASSWORD: undefined });
    const body = { sources: [{ dataset: { id: '11111111-2222-3333-4444-555555555555', kind: 'notion', name: 'J' }, config: { entries: {} } }] };
    const res = await handleApi(req('/api/embed-config', { method: 'POST', body: JSON.stringify(body) }), e);
    expect(await res.json()).toEqual({ saved: 1 });
    expect(await e.store.get('embed-sources')).toContain('11111111-2222-3333-4444-555555555555');
  });
});

let n = 0;
const t = (date: string, r: number, optional: Record<string, unknown> = {}): StandardTrade => ({
  id: `t${++n}`, trade_date: date, currency_pair: 'EURUSD', setup: '3 Touch', risk_percentage: 0.25, result_r: r, profit_loss_percentage: r * 0.25,
  optional: { profit_loss_amount: r * 250, ...optional } as StandardTrade['optional'],
  source: { kind: 'notion', datasetId: 'd', datasetName: 'J', recordId: `t${n}`, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: {} },
});

describe('widgets', () => {
  const trades = [
    t('2026-11-02', 2), t('2026-11-03', -1), t('2026-11-03', 1), t('2026-12-01', -1),
    t('2026-11-10', 3, { trade_status: 'missed', missed_reason: 'Hesitation', trading_session: 'London' }),
    t('2026-11-12', 2, { trade_status: 'missed', missed_reason: 'Hesitation', trading_session: 'London' }),
    t('2026-11-14', -1, { trade_status: 'missed', missed_reason: 'Away from screen', trading_session: 'New York' }),
  ];
  it('summarises one month of taken trades', () => {
    expect(monthWidget(trades, '2026-11')).toMatchObject({ label: 'November 2026', trades: 3, netR: 2, netPl: 0.5, netAmount: 500, profitFactor: 3 });
    expect(monthWidget(trades, '2026-11').winRate).toBeCloseTo(2 / 3);
  });
  it('builds a cumulative equity line in R or %', () => {
    expect(equityWidget(trades, { metric: 'r', label: 'All time' }).points).toEqual([
      { date: '2026-11-02', value: 2 }, { date: '2026-11-03', value: 2 }, { date: '2026-12-01', value: 1 },
    ]);
    expect(equityWidget(trades, { metric: 'pct', from: '2026-12-01', label: 'x' }).total).toBe(-0.25);
  });
  it('finds where missed trades cluster this quarter', () => {
    const w = missedWidget(trades, '2026-12-05');
    expect(w).toMatchObject({ label: 'Q4 2026', missed: 3, leftOnTable: 5, avoided: 1 });
    expect(w.patterns[0]).toEqual({ text: '2 of 3 missed trades were down to “Hesitation” — 5R left on the table.', lowSample: true });
    expect(w.patterns.some((p) => p.text.includes('London session'))).toBe(true);
  });
});
