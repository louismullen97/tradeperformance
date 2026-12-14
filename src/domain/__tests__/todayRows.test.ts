import { describe, expect, it } from 'vitest';
import { loadTodayRows, moveRow, saveTodayRows, TODAY_ROWS } from '../review/todayRows';

const mem = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};

describe('Today rows', () => {
  it('shows every row until you choose, then only yours in your order', () => {
    const s = mem();
    expect(loadTodayRows(s)).toEqual([...TODAY_ROWS]);
    saveTodayRows(['flow', 'forecast', 'gone' as never], s);
    expect(loadTodayRows(s)).toEqual(['flow', 'forecast']);
    expect(moveRow(['flow', 'forecast'], 'forecast', -1)).toEqual(['forecast', 'flow']);
    expect(moveRow(['flow', 'forecast'], 'flow', -1)).toEqual(['flow', 'forecast']);
  });
});
