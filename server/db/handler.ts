import type { TradeRow } from '../../src/domain/db/tradeRow';
import { json } from '../platform/env';
import { migrate, type Sql } from './sql';

/** Where images are kept: R2 in production, a folder locally. */
export interface BlobStore {
  put(key: string, data: ArrayBuffer, contentType: string): Promise<void>;
  /** `range` reads just those bytes (video players ask for parts). */
  get(key: string, range?: ByteRange): Promise<{ body: ArrayBuffer | ReadableStream; contentType: string } | null>;
}
export interface ByteRange {
  offset: number;
  length: number;
}

/** A `Range: bytes=…` header against a file of `size` bytes: the bytes asked for, null for the whole file, 'bad' if it can't be met. */
export function parseRange(header: string | null, size: number): ByteRange | null | 'bad' {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!m || (!m[1] && !m[2])) return header ? 'bad' : null;
  let start: number, end: number;
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  return start > end || start >= size ? 'bad' : { offset: start, length: end - start + 1 };
}

/** The account behind the shared password (APP_PASSWORD), and the one OWNER_EMAIL signs in to. */
export const OWNER = 'owner';

/** Tables the sync, save and export routes may touch, in dependency order. */
export const TABLES = ['accounts', 'trades', 'moments', 'playbook', 'daily_log', 'plans', 'property_defs', 'pages', 'clips', 'bodies', 'images'] as const;
type Table = (typeof TABLES)[number];
const SYSTEM = new Set(['user_id', 'seq', 'version', 'created_at', 'updated_at', 'import_hash']);
const IMPORT_COLS = ['id', 'notion_id', 'status', 'trade_date', 'currency_pair', 'setup', 'direction', 'timeframe', 'risk_percentage', 'result_r', 'profit_loss_percentage', 'props', 'import_hash'] as const;
const MAX_IMPORT = 500;
const MAX_IMAGE = 10 * 1024 * 1024;
const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp|heic|heif)$/;
const MAX_VIDEO = 60 * 1024 * 1024;
const VIDEO_TYPES = /^video\/(mp4|webm|quicktime)$/;

const err = (status: number, code: string, message: string) => json(status, { error: { code, message } });
const now = () => new Date().toISOString();

/** Hands out `n` change numbers and returns the last one. */
async function takeSeq(sql: Sql, user: string, n = 1): Promise<number> {
  await sql.run('INSERT OR IGNORE INTO users (id) VALUES (?)', [user]);
  const [{ seq }] = await sql.all<{ seq: number }>('UPDATE users SET seq = seq + ? WHERE id = ? RETURNING seq', [n, user]);
  return seq;
}

const columns = new Map<string, string[]>();
async function columnsOf(sql: Sql, table: Table): Promise<string[]> {
  if (!columns.has(table)) columns.set(table, (await sql.all<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name));
  return columns.get(table)!;
}

/**
 *   GET  /api/db/status             is the database there, and how many trades
 *   GET  /api/db/changes?since=N    every row changed after change number N (tombstones included); &tables=a,b for some
 *   POST /api/db/save               one row with its version; 409 with the current row if it changed meanwhile
 *   POST /api/db/import/trades      Notion trades, matched on id; unchanged ones are skipped
 *   GET  /api/db/export             everything, as a JSON download
 *   POST /api/db/images, GET /api/db/images/:id
 */
export async function handleDbApi(request: Request, path: string, sql: Sql | undefined, blobs: BlobStore | undefined, user = OWNER): Promise<Response> {
  if (!sql) return err(503, 'no_database', 'The Tradelens database is not set up on this site yet.');
  await migrate(sql);
  const method = request.method;

  if (path === '/status' && method === 'GET') {
    const [{ trades }] = await sql.all<{ trades: number }>('SELECT COUNT(*) AS trades FROM trades WHERE user_id = ? AND deleted_at IS NULL', [user]);
    const [acct] = await sql.all<{ seq: number }>('SELECT seq FROM users WHERE id = ?', [user]);
    return json(200, { ok: true, trades, seq: acct?.seq ?? 0, images: !!blobs });
  }

  if (path === '/changes' && method === 'GET') {
    const params = new URL(request.url).searchParams;
    const since = Math.max(0, Number(params.get('since')) || 0);
    const limit = Math.min(2000, Math.max(1, Number(params.get('limit')) || 1000));
    // ?tables=pages,moments reads just those, so a page sync doesn't fetch every trade.
    const asked = params.get('tables')?.split(',');
    const tables = asked ? TABLES.filter((t) => asked.includes(t)) : TABLES;
    const out: Record<string, Record<string, unknown>[]> = {};
    let cut = Infinity;
    for (const t of tables) {
      out[t] = await sql.all(`SELECT * FROM ${t} WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?`, [user, since, limit]);
      // A full page may have more behind it: stop every table at the same change number so nothing is skipped.
      if (out[t].length === limit) cut = Math.min(cut, Number(out[t][limit - 1].seq));
    }
    const more = cut !== Infinity;
    if (more) for (const t of tables) out[t] = out[t].filter((r) => Number(r.seq) <= cut);
    const [acct] = await sql.all<{ seq: number }>('SELECT seq FROM users WHERE id = ?', [user]);
    return json(200, { seq: more ? cut : (acct?.seq ?? since), more, changes: out });
  }

  if (path === '/save' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as { table?: string; row?: Record<string, unknown>; version?: number | null } | null;
    const table = TABLES.find((t) => t === body?.table);
    const row = body?.row;
    if (!table || table === 'bodies' || table === 'images' || !row || typeof row.id !== 'string' || !row.id) return err(400, 'bad_request', 'Send a table, a row with an id, and its version.');
    const allowed = (await columnsOf(sql, table)).filter((c) => !SYSTEM.has(c) && c !== 'id' && c in row);
    const values = allowed.map((c) => (row[c] !== null && typeof row[c] === 'object' ? JSON.stringify(row[c]) : row[c]));
    const seq = await takeSeq(sql, user);
    const at = now();
    if (body.version == null) {
      const cols = ['id', 'user_id', 'seq', 'created_at', 'updated_at', ...allowed];
      const inserted = await sql.run(`INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, [row.id, user, seq, at, at, ...values]);
      if (!inserted) return conflict(sql, user, table, row.id);
    } else {
      const set = [...allowed.map((c) => `${c} = ?`), 'version = version + 1', 'seq = ?', 'updated_at = ?'].join(', ');
      const changed = await sql.run(`UPDATE ${table} SET ${set} WHERE id = ? AND user_id = ? AND version = ?`, [...values, seq, at, row.id, user, body.version]);
      if (!changed) return conflict(sql, user, table, row.id);
    }
    const [saved] = await sql.all(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`, [row.id, user]);
    return json(200, { row: saved });
  }

  if (path === '/import/trades' && method === 'POST') {
    const body = (await request.json().catch(() => null)) as { rows?: TradeRow[]; removed?: string[] } | null;
    const rows = (body?.rows ?? []).filter((r) => r && typeof r.id === 'string' && typeof r.trade_date === 'string' && typeof r.currency_pair === 'string');
    const removed = (body?.removed ?? []).filter((id) => typeof id === 'string');
    if (rows.length + removed.length > MAX_IMPORT) return err(413, 'too_many', `Send at most ${MAX_IMPORT} trades at a time.`);
    if (!rows.length && !removed.length) return json(200, { written: 0, removed: 0 });
    let seq = (await takeSeq(sql, user, rows.length + removed.length)) - rows.length - removed.length;
    const at = now();
    const cols = ['user_id', 'seq', 'created_at', 'updated_at', ...IMPORT_COLS];
    const update = [...IMPORT_COLS.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`), 'seq = excluded.seq', 'updated_at = excluded.updated_at', 'deleted_at = NULL', 'version = trades.version + 1'];
    const upsert = `INSERT INTO trades (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
      ON CONFLICT (id) DO UPDATE SET ${update.join(', ')}
      WHERE trades.user_id = excluded.user_id AND (trades.import_hash IS NOT excluded.import_hash OR trades.deleted_at IS NOT NULL)`;
    const list: [string, unknown[]][] = [
      ...rows.map((r): [string, unknown[]] => [upsert, [user, ++seq, at, at, ...IMPORT_COLS.map((c) => r[c] ?? null)]]),
      ...removed.map((id): [string, unknown[]] => ['UPDATE trades SET deleted_at = ?, seq = ?, updated_at = ?, version = version + 1 WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [at, ++seq, at, id, user]]),
    ];
    for (let i = 0; i < list.length; i += 100) await sql.batch(list.slice(i, i + 100));
    return json(200, { written: rows.length, removed: removed.length });
  }

  if (path === '/export' && method === 'GET') {
    const tables: Record<string, unknown[]> = {};
    for (const t of TABLES) tables[t] = await sql.all(`SELECT * FROM ${t} WHERE user_id = ?`, [user]);
    return json(200, { exportedAt: now(), app: 'Tradelens', tables }, { 'Content-Disposition': `attachment; filename="tradelens-export-${now().slice(0, 10)}.json"` });
  }

  if (path === '/images' && method === 'POST') {
    if (!blobs) return err(503, 'no_images', 'Image storage is not set up on this site yet.');
    // Clips' video goes through here too; a codec suffix (video/webm;codecs=vp9) is dropped.
    const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim();
    const video = VIDEO_TYPES.test(type);
    if (!video && !IMAGE_TYPES.test(type)) return err(415, 'bad_type', 'Send a PNG, JPEG, GIF, WebP or HEIC image, or an MP4 or WebM video.');
    // shortcut: whole body in memory (fine to 60 MB in a Worker), stream to R2 if longer videos are allowed
    const data = await request.arrayBuffer();
    if (!data.byteLength || data.byteLength > (video ? MAX_VIDEO : MAX_IMAGE)) return err(413, 'too_big', video ? 'Videos can be up to 60 MB.' : 'Images can be up to 10 MB.');
    const id = crypto.randomUUID();
    const key = `${user}/${id}`;
    await blobs.put(key, data, type);
    await sql.run('INSERT INTO images (id, user_id, seq, created_at, r2_key, content_type, bytes) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, user, await takeSeq(sql, user), now(), key, type, data.byteLength]);
    return json(200, { id, url: `/api/db/images/${id}` });
  }

  const image = /^\/images\/([0-9a-f-]{36})$/.exec(path);
  if (image && method === 'GET') {
    const [row] = await sql.all<{ r2_key: string; bytes: number }>('SELECT r2_key, bytes FROM images WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [image[1], user]);
    // Safari and iPhones only play and seek video when parts of the file can be asked for (206).
    const range = row ? parseRange(request.headers.get('Range'), row.bytes) : null;
    if (range === 'bad') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${row!.bytes}` } });
    const blob = row && blobs ? await blobs.get(row.r2_key, range ?? undefined) : null;
    if (!blob) return err(404, 'not_found', 'No such image.');
    const headers: Record<string, string> = { 'Content-Type': blob.contentType, 'Cache-Control': 'private, max-age=31536000, immutable', 'Accept-Ranges': 'bytes' };
    if (!range) return new Response(blob.body, { headers: { ...headers, 'Content-Length': String(row.bytes) } });
    headers['Content-Range'] = `bytes ${range.offset}-${range.offset + range.length - 1}/${row.bytes}`;
    headers['Content-Length'] = String(range.length);
    return new Response(blob.body, { status: 206, headers });
  }

  return err(404, 'not_found', `No route /api/db${path}`);
}

async function conflict(sql: Sql, user: string, table: Table, id: string): Promise<Response> {
  const [current] = await sql.all(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`, [id, user]);
  return json(409, { error: { code: 'conflict', message: current ? 'This was changed somewhere else. Reload it and try again.' : 'No such record.' }, current: current ?? null });
}

/** Removes an account and everything in it (images stay in R2 until the nightly backup rotates; the rows pointing at them go). */
export async function deleteAccount(sql: Sql, user: string): Promise<void> {
  await migrate(sql);
  await sql.batch([...[...TABLES].reverse().map((t): [string, unknown[]] => [`DELETE FROM ${t} WHERE user_id = ?`, [user]]), ['DELETE FROM users WHERE id = ?', [user]]]);
}

/** Every table as JSON, for the nightly backup. */
export async function exportAll(sql: Sql): Promise<string> {
  await migrate(sql);
  const tables: Record<string, unknown[]> = {};
  for (const t of TABLES) tables[t] = await sql.all(`SELECT * FROM ${t}`);
  return JSON.stringify({ exportedAt: now(), app: 'Tradelens', tables });
}
