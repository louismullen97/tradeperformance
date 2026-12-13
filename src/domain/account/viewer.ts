/**
 * One browser, several accounts: everything Tradelens keeps in localStorage belongs to whoever is signed in.
 * When a different account signs in, the previous one's data is moved aside (not deleted) and the new one's
 * comes back, so nothing unsent is lost and nobody sees someone else's journal.
 */
const VIEWER = 'tradelens.viewer';
const STASH = 'tradelens.stash.';
/** Settings of the device, not of the account. */
const DEVICE = new Set(['tradelens.theme', 'tradelens.motion', VIEWER]);

export function switchUser(id: string, storage: Storage = localStorage): 'same' | 'switched' {
  const previous = storage.getItem(VIEWER);
  if (previous === id) return 'same';
  const own = (k: string) => k.startsWith('tradelens.') && !DEVICE.has(k) && !k.startsWith(STASH);
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)!).filter(own);
  // Before accounts, everything here was the owner's.
  const outgoing = previous ?? 'owner';
  if (outgoing !== id && keys.length) {
    storage.setItem(STASH + outgoing, JSON.stringify(Object.fromEntries(keys.map((k) => [k, storage.getItem(k)]))));
    for (const k of keys) storage.removeItem(k);
  }
  const back = storage.getItem(STASH + id);
  if (back && outgoing !== id) {
    for (const [k, v] of Object.entries(JSON.parse(back) as Record<string, string>)) storage.setItem(k, v);
    storage.removeItem(STASH + id);
  }
  storage.setItem(VIEWER, id);
  return 'switched';
}
