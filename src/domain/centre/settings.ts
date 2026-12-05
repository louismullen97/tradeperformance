import type { CentreRole } from './detect';

/** Which database plays which Trading Centre role (dataset ids), saved after detection. */
export interface CentreSettings {
  roles: Partial<Record<CentreRole, string[]>>;
  lastSync?: string;
  /** Databases switched off: never synced, and their trades are kept out of Tradelens. */
  excluded?: string[];
}

const KEY = 'tradelens.centre.v1';

export function loadCentre(): CentreSettings {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? { roles: {} };
  } catch {
    return { roles: {} };
  }
}

export function saveCentre(s: CentreSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

/** The database used for a single-instance role (daily, plans, reviews, …). */
export const centreTarget = (role: CentreRole): string | undefined => loadCentre().roles[role]?.[0];

export const isExcluded = (datasetId: string): boolean => (loadCentre().excluded ?? []).includes(datasetId);

/** Switch a database off (or back on). Its role assignment is dropped while it's off. */
export function setExcluded(datasetId: string, excluded: boolean) {
  const s = loadCentre();
  const list = new Set(s.excluded ?? []);
  if (excluded) list.add(datasetId);
  else list.delete(datasetId);
  const roles = excluded
    ? (Object.fromEntries(Object.entries(s.roles).map(([k, ids]) => [k, (ids ?? []).filter((id) => id !== datasetId)])) as CentreSettings['roles'])
    : s.roles;
  saveCentre({ ...s, roles, excluded: [...list] });
}
