import type { PageRow } from '../../domain/pages/pages';

/**
 * Lab pages and Tradelens lessons: kept in this browser so they open at once and work offline, and copied to
 * Tradelens' database (the `pages` table) so they reach your other devices. Without a database on the site,
 * they stay on this device ("device").
 */
const KEY = 'tradelens.pages.v1';
const API = '/api/db';
/** A row any synced table can hold here: its server version and when it last changed. */
export interface SyncRow {
  id: string;
  version: number | null;
  updated_at: string;
  deleted_at?: string | null;
}
/** Number of unsent edits; cleared once the database has the latest. */
type Local<R> = R & { dirty?: number };
type Saved<R> = { seq: number; rows: Record<string, Local<R>> };
export type PageSync = 'saved' | 'saving' | 'device' | 'offline';

const nowIso = () => new Date().toISOString();
export const parse = (v: unknown, fallback: unknown) => {
  if (typeof v !== 'string') return v ?? fallback;
  try {
    return JSON.parse(v);
  } catch {
    return fallback;
  }
};

/** Kept in this browser and copied to one table of Tradelens' database; pages and clips use it. */
export class SyncStore<R extends SyncRow> {
  protected data: Saved<R> = { seq: 0, rows: {} };
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  state: PageSync;

  constructor(
    private remote: boolean,
    private readonly table: { name: string; key: string; parse: (s: Record<string, unknown>) => R },
    private readonly storage: Storage | undefined = globalThis.localStorage,
    private readonly http: typeof fetch = (...a) => fetch(...a),
  ) {
    this.state = remote ? 'saved' : 'device';
    this.load();
    // Another window (a popped-out page) saved: show its changes here too.
    globalThis.addEventListener?.('storage', (e) => {
      if (e.key === this.table.key) {
        this.load();
        this.emit();
      }
    });
    if (remote) globalThis.addEventListener?.('online', () => void this.push());
  }

  private load() {
    try {
      this.data = JSON.parse(this.storage?.getItem(this.table.key) ?? 'null') ?? { seq: 0, rows: {} };
    } catch {
      this.data = { seq: 0, rows: {} };
    }
  }
  private persist() {
    try {
      this.storage?.setItem(this.table.key, JSON.stringify(this.data));
    } catch {
      /* storage full: the database copy still has it */
    }
  }
  /** Goes up on every change, for React's useSyncExternalStore. */
  version = 0;
  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }
  private setState(s: PageSync) {
    if (this.state !== s) {
      this.state = s;
      this.emit();
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Every row not deleted, in no order. */
  all(): R[] {
    return Object.values(this.data.rows).filter((r) => !r.deleted_at);
  }

  get(id: string): R | undefined {
    const r = this.data.rows[id];
    return r && !r.deleted_at ? r : undefined;
  }

  /** Saves here at once and sends it to the database shortly after (edits made meanwhile go together). */
  save(row: Omit<R, 'version' | 'updated_at'>): R {
    const was = this.data.rows[row.id];
    const saved = { ...row, version: was?.version ?? null, updated_at: nowIso(), dirty: (was?.dirty ?? 0) + 1 } as Local<R>;
    this.data.rows[row.id] = saved;
    this.persist();
    this.emit();
    this.later();
    return saved;
  }

  remove(id: string) {
    const was = this.data.rows[id];
    if (!was) return;
    if (!this.remote || was.version === null) delete this.data.rows[id];
    else this.data.rows[id] = { ...was, deleted_at: nowIso(), dirty: (was.dirty ?? 0) + 1 };
    this.persist();
    this.emit();
    this.later();
  }

  private later() {
    if (!this.remote) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.push(), 800);
  }

  /** Sends every unsent edit. One run at a time; a run started meanwhile waits for it. */
  push(): Promise<void> {
    if (!this.remote) return Promise.resolve();
    clearTimeout(this.timer);
    const run = async () => {
      for (const r of Object.values(this.data.rows).filter((x) => x.dirty)) {
        if (!(await this.send(r))) return;
      }
      this.setState('saved');
    };
    const next = (this.running ?? Promise.resolve()).then(run, run);
    this.running = next.finally(() => {
      if (this.running === next) this.running = null;
    });
    return next;
  }

  /** False when the database can't be reached, so the rest wait for the next try. */
  private async send(r: Local<R>, retried = false): Promise<boolean> {
    this.setState('saving');
    const { dirty, version, updated_at: _u, ...row } = r;
    let res: Response;
    try {
      res = await this.http(`${API}/save`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table: this.table.name, row, version }) });
    } catch {
      this.setState('offline');
      return false;
    }
    if (res.status === 503) {
      this.remote = false;
      this.setState('device');
      return false;
    }
    const body = (await res.json().catch(() => null)) as { row?: { version: number }; current?: { version: number } | null } | null;
    // Changed on another device meanwhile: the edit made here is the newer one, so it's saved over that.
    if (res.status === 409 && body?.current && !retried) return this.send({ ...r, version: body.current.version }, true);
    if (!res.ok || !body?.row) {
      this.setState('offline');
      return false;
    }
    const now = this.data.rows[r.id];
    if (now) {
      if (now.deleted_at && now.dirty === dirty) delete this.data.rows[r.id];
      else this.data.rows[r.id] = { ...now, version: body.row.version, dirty: now.dirty === dirty ? undefined : now.dirty };
      this.persist();
    }
    return true;
  }

  /** Brings in pages saved on other devices. Unsent edits made here are kept (and sent next). */
  async pull(): Promise<void> {
    if (!this.remote) return;
    await this.push();
    if (!this.remote) return;
    let since = this.data.seq;
    try {
      for (let page = 0; page < 20; page++) {
        const res = await this.http(`${API}/changes?since=${since}&tables=${this.table.name}`);
        if (res.status === 503) {
          this.remote = false;
          return this.setState('device');
        }
        if (!res.ok) return this.setState('offline');
        const body = (await res.json()) as { seq: number; more: boolean; changes: Record<string, Record<string, unknown>[] | undefined> };
        if (body.seq < since) {
          since = 0; // the database was rebuilt: read it all again
          continue;
        }
        for (const s of body.changes[this.table.name] ?? []) {
          const id = String(s.id);
          if (this.data.rows[id]?.dirty) continue;
          if (s.deleted_at) delete this.data.rows[id];
          else this.data.rows[id] = this.table.parse(s);
        }
        since = body.seq;
        if (!body.more) break;
      }
      this.data.seq = since;
      this.persist();
      this.emit();
    } catch {
      this.setState('offline');
    }
  }
}

/** A database row of `pages` as the app holds it. */
const pageFrom = (s: Record<string, unknown>): PageRow => ({
  id: String(s.id),
  kind: s.kind === 'lesson' || s.kind === 'body' ? s.kind : 'page',
  title: String(s.title ?? ''),
  type: (s.type as string | null) ?? null,
  day: String(s.day),
  doc: parse(s.doc, []) as unknown[],
  text: String(s.text ?? ''),
  props: parse(s.props, {}) as Record<string, unknown>,
  version: Number(s.version),
  updated_at: String(s.updated_at),
});

export class PageStore extends SyncStore<PageRow> {
  constructor(remote: boolean, storage?: Storage, http?: typeof fetch) {
    super(remote, { name: 'pages', key: KEY, parse: pageFrom }, storage, http);
  }
  /** Newest first. */
  list(kind: PageRow['kind']): PageRow[] {
    return this.all()
      .filter((r) => r.kind === kind)
      .sort((a, b) => b.day.localeCompare(a.day) || b.updated_at.localeCompare(a.updated_at));
  }
}
