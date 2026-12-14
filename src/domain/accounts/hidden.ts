import { mirrored } from '../sync/mirror';

const KEY = 'tradelens.accountsHidden.v1';
const norm = (s: string) => s.trim().toLowerCase();

/** Accounts removed in Tradelens. Trades keep their Account tag; the account just stops being listed. */
export function hiddenAccounts(storage: Storage = localStorage): Set<string> {
  try {
    return new Set((JSON.parse(storage.getItem(KEY) ?? '[]') as string[]).map(norm));
  } catch {
    return new Set();
  }
}

export const isHidden = (name: string, hidden: Set<string>) => hidden.has(norm(name));

export function setHidden(name: string, hide: boolean, storage: Storage = localStorage): void {
  const s = hiddenAccounts(storage);
  if (hide) s.add(norm(name));
  else s.delete(norm(name));
  storage.setItem(KEY, JSON.stringify([...s]));
  mirrored(KEY, storage);
}
