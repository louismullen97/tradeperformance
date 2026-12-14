import { describe, expect, it } from 'vitest';
import { hiddenAccounts, isHidden, setHidden } from '../accounts/hidden';

const mem = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};

describe('hidden accounts', () => {
  it('hides and shows again, ignoring case and spaces', () => {
    const s = mem();
    setHidden(' FFX ', true, s);
    expect(isHidden('ffx', hiddenAccounts(s))).toBe(true);
    expect(isHidden('FTMO', hiddenAccounts(s))).toBe(false);
    setHidden('ffx', false, s);
    expect(hiddenAccounts(s).size).toBe(0);
  });
});
