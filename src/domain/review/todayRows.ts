import { mirrored } from '../sync/mirror';

/** Rows of the Dashboard's Today panel, in their default order. */
export const TODAY_ROWS = ['forecast', 'moment', 'flow', 'review', 'trade', 'habits'] as const;
export type TodayRow = (typeof TODAY_ROWS)[number];
export const TODAY_ROW_LABEL: Record<TodayRow, string> = { forecast: 'Forecast', moment: 'Moment', flow: 'Flow', review: 'Review day', trade: 'Log trade', habits: 'Habits' };

const KEY = 'tradelens.todayRows.v1';

/** The rows you chose to see, in your order; every row when nothing was chosen yet. */
export function loadTodayRows(storage: Storage | undefined = globalThis.localStorage): TodayRow[] {
  try {
    const v = JSON.parse(storage?.getItem(KEY) ?? 'null');
    return Array.isArray(v) ? v.filter((k): k is TodayRow => (TODAY_ROWS as readonly string[]).includes(k)) : [...TODAY_ROWS];
  } catch {
    return [...TODAY_ROWS];
  }
}

export function saveTodayRows(rows: TodayRow[], storage: Storage = localStorage) {
  storage.setItem(KEY, JSON.stringify(rows));
  mirrored(KEY, storage);
}

/** Moves a shown row one place up (-1) or down (+1). */
export function moveRow(rows: TodayRow[], k: TodayRow, by: -1 | 1): TodayRow[] {
  const i = rows.indexOf(k);
  const j = i + by;
  if (i < 0 || j < 0 || j >= rows.length) return rows;
  const next = [...rows];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
