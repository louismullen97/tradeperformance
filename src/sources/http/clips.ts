import { clipFrom, type Clip } from '../../domain/clips/clips';
import { SyncStore } from './pages';

/** Clips' details sync like pages; their video uploads separately (see `uploadPending`). */
export class ClipStore extends SyncStore<Clip> {
  constructor(remote: boolean) {
    super(remote, { name: 'clips', key: 'tradelens.clips.v1', parse: clipFrom });
  }
  /** Newest first. */
  list(): Clip[] {
    return this.all().sort((a, b) => b.day.localeCompare(a.day) || b.updated_at.localeCompare(a.updated_at));
  }
}

/**
 * Videos not yet uploaded wait in this browser (IndexedDB), so a clip is never lost to a failed upload.
 * Sites without video storage keep them here for good: they play from this browser only.
 */
interface Pending {
  id: string;
  video: Blob;
  poster: Blob | null;
}
const DB = 'tradelens-clips';
function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('pending', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = run(d.transaction('pending', mode).objectStore('pending'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export const keepLocally = (p: Pending) => tx('readwrite', (s) => s.put(p));
const pending = () => tx<Pending[]>('readonly', (s) => s.getAll());
const forget = (id: string) => tx('readwrite', (s) => s.delete(id));
export const localVideo = (id: string) => tx<Pending | undefined>('readonly', (s) => s.get(id));

/** Uploads one file; null when the site has no video storage (503) or can't be reached. */
async function upload(blob: Blob): Promise<string | null> {
  try {
    const res = await fetch('/api/db/images', { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
    if (!res.ok) return null;
    return ((await res.json()) as { id: string }).id;
  } catch {
    return null;
  }
}

let running: Promise<void> | null = null;
/** Sends every waiting video; each clip gets its media id once its upload succeeds. Safe to call often. */
export function uploadPending(store: ClipStore): Promise<void> {
  running ??= (async () => {
    try {
      for (const p of await pending()) {
        const clip = store.get(p.id);
        if (!clip) {
          await forget(p.id); // deleted before it uploaded
          continue;
        }
        const media = clip.media_id ?? (await upload(p.video));
        if (!media) return; // no storage or offline: try again later
        const poster = clip.poster_id ?? (p.poster ? await upload(p.poster) : null);
        store.save({ ...clip, media_id: media, poster_id: poster });
        await forget(p.id);
      }
    } catch {
      /* IndexedDB unavailable (private window): nothing waiting */
    } finally {
      running = null;
    }
  })();
  return running;
}

export const mediaUrl = (id: string) => `/api/db/images/${id}`;
