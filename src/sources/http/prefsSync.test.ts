import { describe, expect, it } from 'vitest';
import { syncPrefs } from './prefsSync';
import { mirrored, onMirroredSave } from '../../domain/sync/mirror';
import type { PageRow } from '../../domain/pages/pages';

function memory(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, get length() { return m.size; } };
}
function fakeStore(rows: Record<string, string>, state: 'saved' | 'offline' = 'saved') {
  const saved: Record<string, string> = {};
  return {
    saved,
    state,
    pull: async () => {},
    get: (id: string) => (id in rows ? ({ props: { value: rows[id] } } as unknown as PageRow) : undefined),
    save: (r: Omit<PageRow, 'version' | 'updated_at'>) => ((saved[r.id] = String(r.props.value)), r as PageRow),
  };
}

describe('habits and reflections across devices', () => {
  it('takes the database copy over this browser, and uploads what the database lacks', async () => {
    const storage = memory({ 'tradelens.habits.v1': '{"old":1}', 'tradelens.reflections.v1': '{"week:x":{}}' });
    const store = fakeStore({ 'prefs:tradelens.habits.v1': '{"new":1}' });
    let changed = 0;
    await syncPrefs(store, () => changed++, storage)();
    expect(storage.getItem('tradelens.habits.v1')).toBe('{"new":1}');
    expect(store.saved).toEqual({ 'prefs:tradelens.reflections.v1': '{"week:x":{}}' });
    expect(changed).toBe(1);
  });

  it('changes and uploads nothing while offline', async () => {
    const storage = memory({ 'tradelens.habits.v1': '{"old":1}' });
    const store = fakeStore({ 'prefs:tradelens.habits.v1': '{"new":1}' }, 'offline');
    await syncPrefs(store, () => {}, storage)();
    expect(storage.getItem('tradelens.habits.v1')).toBe('{"old":1}');
    expect(store.saved).toEqual({});
  });

  it('sends a save made in this browser, not one to another storage', () => {
    const was = globalThis.localStorage;
    const local = memory();
    Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true });
    try {
      const store = fakeStore({});
      syncPrefs(store, () => {}, local);
      local.setItem('tradelens.mistakes.v1', '{"week:y":[]}');
      mirrored('tradelens.mistakes.v1', local);
      mirrored('tradelens.habits.v1', memory({ 'tradelens.habits.v1': '{}' }));
      expect(store.saved).toEqual({ 'prefs:tradelens.mistakes.v1': '{"week:y":[]}' });
    } finally {
      onMirroredSave(null);
      Object.defineProperty(globalThis, 'localStorage', { value: was, configurable: true });
    }
  });
});
