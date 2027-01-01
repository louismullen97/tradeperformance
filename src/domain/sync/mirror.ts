/**
 * Data saved in the browser that should follow you to your other devices. The save functions call
 * `mirrored(key)`; sources/http/prefsSync.ts sends it to Tradelens' database and brings back newer copies.
 */
export const MIRRORED = [
  'tradelens.habits.v1',
  'tradelens.reflections.v1',
  'tradelens.mistakes.v1',
  // Weeks reviewed (the streak) and review pages made, ticked in Previous.
  'tradelens.weeksReviewed.v1',
  'tradelens.reviewsPublished.v1',
  // Which stat boxes the Dashboard shows.
  'tradelens.dashboard.v1',
  // Accounts removed in Settings → Accounts.
  'tradelens.accountsHidden.v1',
  // Lab projects: which databases are backtests, recaps or challenges.
  'tradelens.labProjects.v1',
  'tradelens.todayRows.v1',
  // Knowledge collections, and which trades were asked for an after chart.
  'tradelens.collections.v1',
  'tradelens.after.v1',
  // Tags taken off a picker's list.
  'tradelens.hiddenTags.v1',
  // Lab studies: filters, notes, observations and rules.
  'tradelens.studies.v1',
  // Year reviews: rules ticked, saved and the year marked complete.
  'tradelens.yearReview.v1',
  // Your tag groups for the tag pickers (Settings → Tags).
  'tradelens.tagGroups.v1',
] as const;

let hook: ((key: string) => void) | null = null;
export const onMirroredSave = (fn: ((key: string) => void) | null) => void (hook = fn);
/** Called after one of the MIRRORED keys was written to this browser's storage. */
export const mirrored = (key: string, storage: unknown) => {
  if (storage && storage === globalThis.localStorage) hook?.(key);
};
