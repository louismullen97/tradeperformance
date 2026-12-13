import { mirrored } from '../sync/mirror';
/** Written answers to a period's reflection questions, keyed by plan key (week:2026-11-23). */
export type Reflection = Record<string, string>;

const KEY = 'tradelens.reflections.v1';

function readAll(storage: Pick<Storage, 'getItem'> | undefined): Record<string, Reflection> {
  try {
    const v: unknown = JSON.parse(storage?.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Reflection>) : {};
  } catch {
    return {};
  }
}

export function loadReflection(key: string, storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Reflection {
  return readAll(storage)[key] ?? {};
}

export function saveReflection(key: string, r: Reflection, storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify({ ...readAll(storage), [key]: r }));
    mirrored(KEY, storage);
  } catch {
    // Private mode or full storage: the answers stay on screen but won't persist.
  }
}

/** True when at least one question has an answer. */
export const reflected = (r: Reflection) => Object.values(r).some((v) => v.trim());
