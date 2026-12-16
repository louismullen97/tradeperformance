import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { handleDbApi, parseRange, type BlobStore } from './handler';
import { syncSql, type Sql } from './sql';
import { toTradeRow, fromTradeRow, type TradeRow } from '../../src/domain/db/tradeRow';
import type { StandardTrade } from '../../src/domain/trades/types';

const trade = (n: number, r = 1, opt: Record<string, unknown> = {}): StandardTrade => ({
  id: `notion:ds:p${n}`, trade_date: `2026-11-${String(n).padStart(2, '0')}`, currency_pair: 'EURUSD', setup: '3 Touch', risk_percentage: 0.25, result_r: r,
  profit_loss_percentage: r * 0.25, optional: { direction: 'Long', positive_tags: ['Patient'], ...opt } as StandardTrade['optional'],
  source: { kind: 'notion', datasetId: 'ds', datasetName: 'Journal', recordId: `p${n}`, mappingConfigId: 'm', batchId: 'b', importedAt: '', originalValues: { Big: { kind: 'text', value: 'x' } as never } },
});

function api(sql: Sql = syncSql(new DatabaseSync(':memory:'))) {
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await handleDbApi(new Request(`http://x/api/db${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }), path.split('?')[0], sql, undefined);
    return { status: res.status, body: (await res.json()) as Record<string, any> };
  };
  return { call, changes: async (since: number, limit = 1000) => (await call('GET', `/changes?since=${since}&limit=${limit}`)).body };
}

describe('Tradelens database API', () => {
  it('says so when there is no database', async () => {
    const res = await handleDbApi(new Request('http://x/api/db/status'), '/status', undefined, undefined);
    expect(res.status).toBe(503);
  });

  it('imports trades, skips unchanged ones, and reports deletes through changes', async () => {
    const { call, changes } = api();
    const rows = [trade(1), trade(2, -1), trade(3, 2)].map(toTradeRow);
    expect((await call('POST', '/import/trades', { rows })).body.written).toBe(3);
    const first = await changes(0);
    expect(first.changes.trades).toHaveLength(3);
    expect(fromTradeRow(first.changes.trades[0] as TradeRow)).toMatchObject({ id: 'notion:ds:p1', setup: '3 Touch', optional: { direction: 'Long' } });

    // The same trades again change nothing; an edited one and a deleted one do.
    await call('POST', '/import/trades', { rows: [toTradeRow(trade(1)), toTradeRow(trade(2, 3))], removed: ['notion:ds:p3'] });
    const next = await changes(first.seq);
    expect(next.changes.trades.map((t: TradeRow) => [t.id, t.result_r, !!t.deleted_at])).toEqual([['notion:ds:p2', 3, false], ['notion:ds:p3', 2, true]]);
    expect((await call('GET', '/status')).body.trades).toBe(2);
  });

  it('pages through changes without skipping any', async () => {
    const { call, changes } = api();
    await call('POST', '/import/trades', { rows: Array.from({ length: 25 }, (_, i) => toTradeRow(trade(i + 1))) });
    const seen: string[] = [];
    let since = 0;
    for (let page = 0; page < 10; page++) {
      const c = await changes(since, 10);
      seen.push(...c.changes.trades.map((t: TradeRow) => t.id));
      since = c.seq;
      if (!c.more) break;
    }
    expect(new Set(seen).size).toBe(25);
  });

  it('rejects a save made over a newer version', async () => {
    const { call } = api();
    const made = await call('POST', '/save', { table: 'moments', row: { id: 'm1', logged_at: '2026-12-01T10:00', type: 'Skip' }, version: null });
    expect(made.body.row.version).toBe(1);
    expect((await call('POST', '/save', { table: 'moments', row: { id: 'm1', outcome: 'Good skip' }, version: 1 })).body.row).toMatchObject({ version: 2, outcome: 'Good skip' });
    const stale = await call('POST', '/save', { table: 'moments', row: { id: 'm1', outcome: 'Missed' }, version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.current.outcome).toBe('Good skip');
    expect((await call('POST', '/save', { table: 'users', row: { id: 'x' }, version: null })).status).toBe(400);
    expect((await call('POST', '/save', { table: 'moments', row: { id: 'm2', 'type) VALUES (1); --': 'x', logged_at: 'a', type: 'Skip' }, version: null })).status).toBe(200);
  });

  it('saves pages with their body, deletes them as tombstones, and reads just pages when asked', async () => {
    const { call, changes } = api();
    await call('POST', '/import/trades', { rows: [toTradeRow(trade(1))] });
    const page = { id: 'pg1', kind: 'page', title: 'Webinar', type: 'Webinar', day: '2026-12-10', doc: [{ type: 'paragraph', content: 'Hi' }], text: 'Hi', props: {} };
    expect((await call('POST', '/save', { table: 'pages', row: page, version: null })).body.row.version).toBe(1);
    await call('POST', '/save', { table: 'pages', row: { id: 'pg1', deleted_at: '2026-12-11T00:00:00Z' }, version: 1 });
    const only = (await call('GET', '/changes?since=0&tables=pages')).body;
    expect(Object.keys(only.changes)).toEqual(['pages']);
    expect(JSON.parse(only.changes.pages[0].doc)).toEqual(page.doc);
    expect(only.changes.pages[0].deleted_at).toBeTruthy();
    expect((await changes(0)).changes.trades).toHaveLength(1);
  });

  it('exports everything', async () => {
    const { call } = api();
    await call('POST', '/import/trades', { rows: [toTradeRow(trade(1))] });
    const out = await call('GET', '/export');
    expect(out.body.tables.trades).toHaveLength(1);
    expect(Object.keys(out.body.tables)).toContain('property_defs');
  });

  it('round-trips a trade without its bulky original values', () => {
    const t = trade(4, 1.5, { trade_status: 'missed', timeframe: '15m' });
    const row = toTradeRow(t);
    expect(row).toMatchObject({ status: 'missed', direction: 'long', timeframe: '15m', notion_id: 'p4' });
    expect(fromTradeRow(row)).toEqual({ ...t, source: { ...t.source, originalValues: {} } });
  });
});

describe('clip video', () => {
  it('reads a Range header', () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange('bytes=0-1', 100)).toEqual({ offset: 0, length: 2 });
    expect(parseRange('bytes=90-', 100)).toEqual({ offset: 90, length: 10 });
    expect(parseRange('bytes=-10', 100)).toEqual({ offset: 90, length: 10 });
    expect(parseRange('bytes=50-500', 100)).toEqual({ offset: 50, length: 50 });
    expect(parseRange('bytes=100-', 100)).toBe('bad');
    expect(parseRange('items=0-1', 100)).toBe('bad');
  });

  it('stores a video and serves part of it (206) for Safari', async () => {
    const sql = syncSql(new DatabaseSync(':memory:'));
    const files = new Map<string, ArrayBuffer>();
    const blobs: BlobStore = {
      put: async (k, d) => void files.set(k, d),
      get: async (k, r) => (files.has(k) ? { body: r ? files.get(k)!.slice(r.offset, r.offset + r.length) : files.get(k)!, contentType: 'video/webm' } : null),
    };
    const up = await handleDbApi(new Request('http://x/api/db/images', { method: 'POST', headers: { 'Content-Type': 'video/webm;codecs=vp9' }, body: new Uint8Array([1, 2, 3, 4, 5]) }), '/images', sql, blobs);
    const { url } = (await up.json()) as { url: string };
    const path = url.replace('/api/db', '');
    const part = await handleDbApi(new Request(`http://x${url}`, { headers: { Range: 'bytes=1-2' } }), path, sql, blobs);
    expect(part.status).toBe(206);
    expect(part.headers.get('Content-Range')).toBe('bytes 1-2/5');
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([2, 3]);
    const bad = await handleDbApi(new Request('http://x/api/db/images', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: new Uint8Array([1]) }), '/images', sql, blobs);
    expect(bad.status).toBe(415);
  });
});
