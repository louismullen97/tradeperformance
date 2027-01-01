import { mirrored } from '../sync/mirror';
import type { WhatIf } from './year';

/** A rule saved from a year review: shown in Log trade as a checklist and scored in the Quarterly review. */
export interface SavedRule {
  id: string;
  text: string;
  setup: string;
  kind: WhatIf['kind'];
  /** R per trade on the trades it applied to, in the year it came from. */
  base: number;
}
export interface YearState {
  picked: string[];
  done?: string;
  saved?: string[];
  rules?: SavedRule[];
  /** Missed reasons marked the other way from the default (in or out of your control). */
  flipped?: string[];
}
const KEY = 'tradelens.yearReview.v1';

export function yearStates(): Record<string, YearState> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}
export function saveYearState(year: number, s: YearState) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...yearStates(), [year]: s }));
    mirrored(KEY, localStorage);
  } catch {
    /* storage unavailable */
  }
}
/** The rules from the latest year review that saved any. */
export function yearRules(): { year: number; rules: SavedRule[] } | null {
  const [year, s] = Object.entries(yearStates()).filter(([, s]) => s.rules?.length).sort((a, b) => Number(b[0]) - Number(a[0]))[0] ?? [];
  return year && s?.rules ? { year: Number(year), rules: s.rules } : null;
}
/** Rules that apply to a trade on this setup. */
export const rulesFor = (rules: SavedRule[], setup: string) => rules.filter((r) => r.setup === 'All' || r.setup === setup);
