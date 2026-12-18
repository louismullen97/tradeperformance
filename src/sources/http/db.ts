import { fromTradeRow, toTradeRow, type TradeRow } from '../../domain/db/tradeRow';
import type { TradeRepository } from '../../domain/trades/repository';
import type { StandardTrade } from '../../domain/trades/types';

/**
 * The app's side of Tradelens' own database (Phase 1). Notion stays the source of truth: after each Notion sync
 * the trades are copied in (only what changed), and with "Read trades from the database" on, the app's trades
 * come back out through the "what changed" feed into a local copy.
 */
const API = '/api/db';
const SENT = 'tradelens.db.sent.v1';
const SEQ = 'tradelens.db.seq.v1';
const READ = 'tradelens.db.read.v1';
/** The local copy the app reads from when the database is on. */
export const DB_TRADES_KEY = 'tradelens.db.trades.v1';
const CHUNK = 500;

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full: the next copy just sends more */
  }
};

export const readsFromDb = () => read(READ, false);
export function setReadsFromDb(on: boolean) {
  write(READ, on);
  if (!on) {
    // Start the local copy afresh next time it's switched on.
    localStorage.removeItem(DB_TRADES_KEY);
    localStorage.removeItem(SEQ);
  }
}

export interface DbStatus {
  ok: boolean;
  trades?: number;
  images?: boolean;
  message?: string;
}

export async function dbStatus(): Promise<DbStatus> {
  try {
    const res = await fetch(`${API}/status`);
    const body = await res.json();
    return res.ok ? body : { ok: false, message: body?.error?.message ?? `The database answered ${res.status}.` };
  } catch {
    return { ok: false, message: "Couldn't reach the database." };
  }
}

/** What would be sent: rows that changed since the last copy, and trades that disappeared from Notion. */
export function tradeChanges(trades: StandardTrade[], sent: Record<string, string>) {
  const rows = trades.map(toTradeRow).filter((r) => sent[r.id] !== r.import_hash);
  const ids = new Set(trades.map((t) => t.id));
  let removed = Object.keys(sent).filter((id) => !ids.has(id));
  // An empty or half-empty list usually means storage was cleared, not that trades were deleted in Notion.
  if (!trades.length || removed.length > Object.keys(sent).length / 2) removed = [];
  return { rows, removed };
}

/** Copies Notion trades into the database. Returns how many were written, or null when there's no database. */
export async function pushTrades(trades: StandardTrade[]): Promise<number | null> {
  const sent = read<Record<string, string>>(SENT, {});
  const { rows, removed } = tradeChanges(trades, sent);
  if (!rows.length && !removed.length) return 0;
  const items: (TradeRow | string)[] = [...rows, ...removed];
  for (let i = 0; i < items.length; i += CHUNK) {
    const part = items.slice(i, i + CHUNK).filter((x): x is TradeRow => typeof x !== 'string');
    const gone = items.slice(i, i + CHUNK).filter((x): x is string => typeof x === 'string');
    const res = await fetch(`${API}/import/trades`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: part, removed: gone }) });
    if (res.status === 503) return null;
    if (!res.ok) throw new Error(`Copying trades to the database failed (${res.status}).`);
    for (const r of part) sent[r.id] = r.import_hash;
    for (const id of gone) delete sent[id];
    write(SENT, sent);
  }
  return rows.length + removed.length;
}

/** Where the feed was read up to for trades logged in Tradelens (separate from the full copy's place). */
export const LOGGED_SEQ = 'tradelens.db.loggedSeq.v1';

/**
 * Brings the local copy up to date from the "what changed" feed. Returns the number of trades changed.
 * `only` limits it to some trades (by id), read from its own place in the feed (`seqKey`).
 */
export async function pullTrades(repo: TradeRepository, { seqKey = SEQ, only = (_id: string) => true }: { seqKey?: string; only?: (id: string) => boolean } = {}): Promise<number> {
  let since = read(seqKey, 0);
  let changed = 0;
  for (let page = 0; page < 50; page++) {
    const res = await fetch(`${API}/changes?since=${since}`);
    if (!res.ok) throw new Error(`Reading the database failed (${res.status}).`);
    const body = (await res.json()) as { seq: number; more: boolean; changes: { trades: TradeRow[] } };
    // The database was rebuilt behind our back: read it all again.
    if (body.seq < since) {
      since = 0;
      continue;
    }
    const rows = body.changes.trades.filter((r) => only(r.id));
    const live = rows.filter((r) => !r.deleted_at);
    if (live.length) await repo.upsertMany(live.map(fromTradeRow));
    for (const r of rows) if (r.deleted_at) await repo.remove(r.id);
    changed += rows.length;
    since = body.seq;
    write(seqKey, since);
    if (!body.more) break;
  }
  return changed;
}

/** Saves a screenshot in the account's image store; returns the address to show it from (this site only). */
export async function uploadImage(img: { contentType: string; base64: string }): Promise<string> {
  return uploadImageBlob(await (await fetch(`data:${img.contentType};base64,${img.base64}`)).blob());
}

/** `onProgress` gets the share sent so far (0–1); it uses XHR because fetch can't report upload progress. */
export function uploadImageBlob(body: Blob, onProgress?: (share: number) => void): Promise<string> {
  return new Promise((ok, fail) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API}/images`);
    xhr.setRequestHeader('Content-Type', body.type);
    if (onProgress) xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => fail(new Error("Couldn't save the photo: no connection."));
    xhr.onload = () => {
      let json: { url?: string; error?: { message?: string } } | null = null;
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300 && json?.url) ok(json.url);
      else fail(new Error(json?.error?.message ?? `Couldn't save the photo (HTTP ${xhr.status}).`));
    };
    xhr.send(body);
  });
}
