import { mirrored } from '../sync/mirror';

/** Tags taken off a picker's list (a typo, or one added to the wrong column). Trades that hold one still show it. */
const KEY = 'tradelens.hiddenTags.v1';

export function hiddenTags(storage: Storage = localStorage): string[] {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** `list` names the picker ("Positive"), so the same tag stays offered in other columns. */
export const hideKey = (list: string, tag: string) => `${list.toLowerCase()}:${tag.toLowerCase()}`;

export function setTagHidden(list: string, tag: string, hide: boolean, storage: Storage = localStorage) {
  const k = hideKey(list, tag);
  const next = hide ? [...new Set([...hiddenTags(storage), k])] : hiddenTags(storage).filter((x) => x !== k);
  try {
    storage.setItem(KEY, JSON.stringify(next));
    mirrored(KEY, storage);
  } catch {
    /* storage blocked: it shows again next visit */
  }
}
