import { MIRRORED, onMirroredSave } from '../../domain/sync/mirror';
import type { PageStore } from './pages';

type Store = Pick<PageStore, 'get' | 'save' | 'pull' | 'state'>;
const rowId = (key: string) => `prefs:${key}`;

/**
 * Habits, reflection answers and weekly mistakes: kept in this browser for speed and copied to the database
 * (as hidden rows of the pages table) so your other devices get them. The newest save wins.
 */
export function syncPrefs(store: Store, onChange: () => void, storage: Storage = globalThis.localStorage) {
  const send = (key: string) => {
    const value = storage.getItem(key);
    if (value === null) return;
    store.save({ id: rowId(key), kind: 'body', title: '', type: null, day: new Date().toISOString().slice(0, 10), doc: [], text: '', props: { value } });
  };
  const refresh = async () => {
    await store.pull();
    // Offline or no database: nothing to compare with, and nothing to upload over.
    if (store.state !== 'saved') return;
    let changed = false;
    for (const key of MIRRORED) {
      const remote = store.get(rowId(key))?.props.value;
      const local = storage.getItem(key);
      if (typeof remote === 'string') {
        if (remote !== local) {
          storage.setItem(key, remote);
          changed = true;
        }
      } else if (local !== null) send(key); // First time on the database: this browser's copy becomes the shared one.
    }
    if (changed) onChange();
  };
  onMirroredSave(send);
  return refresh;
}
