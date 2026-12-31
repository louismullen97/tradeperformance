import type { JournalQuery } from '../journal/journalQuery';
import { mirrored } from '../sync/mirror';
import { badTagsOf, goodTagsOf } from '../tags/tags';
import type { StandardTrade } from '../trades/types';

/** Something you look for on each chart ("2nd bottom wick smaller than the 1st"), and the trades where you saw it. */
export interface Observation {
  id: string;
  text: string;
  on: string[];
}

/** One saved question in the Lab: which trades, what you noticed on their charts, and the rule it led to. */
export interface Study {
  id: string;
  title: string;
  filters: JournalQuery;
  notes: string;
  observations: Observation[];
  definition: string;
  rule: string;
  updated: string;
}

const KEY = 'tradelens.studies.v1';

export function loadStudies(storage: Storage = localStorage): Study[] {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveStudies(list: Study[], storage: Storage = localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(list));
    mirrored(KEY, storage);
  } catch {
    /* storage unavailable */
  }
}

export const newStudy = (): Study => ({ id: crypto.randomUUID(), title: 'New study', filters: { dims: {} }, notes: '', observations: [], definition: '', rule: '', updated: new Date().toISOString() });

const avg = (ts: StandardTrade[]) => (ts.length ? ts.reduce((s, t) => s + t.result_r, 0) / ts.length : 0);

export interface Companion {
  tag: string;
  good: boolean;
  n: number;
  wins: number;
  withR: number;
  withoutR: number;
}

/**
 * Every other tag on these trades: how many carry it, how many of those won, and the average R with and without it.
 * Tags on every trade (the ones you filtered by) say nothing, so they're left out. Worst first.
 */
export function companions(trades: StandardTrade[]): Companion[] {
  const by = new Map<string, { good: boolean; ts: StandardTrade[] }>();
  for (const t of trades)
    for (const [tags, good] of [[goodTagsOf(t), true], [badTagsOf(t), false]] as const)
      for (const tag of tags) {
        const e = by.get(tag) ?? { good, ts: [] };
        if (!e.ts.includes(t)) e.ts.push(t);
        by.set(tag, e);
      }
  return [...by]
    .filter(([, e]) => e.ts.length < trades.length)
    .map(([tag, e]) => ({ tag, good: e.good, n: e.ts.length, wins: e.ts.filter((t) => t.result_r > 0).length, withR: avg(e.ts), withoutR: avg(trades.filter((t) => !e.ts.includes(t))) }))
    .sort((a, b) => a.withR - b.withR || b.n - a.n);
}

/** Strong confluence (2+ positives) against the rest: does it outweigh the warning? */
export function balance(trades: StandardTrade[], min = 2) {
  const strong = trades.filter((t) => goodTagsOf(t).length >= min);
  const rest = trades.filter((t) => goodTagsOf(t).length < min);
  return { strong: { n: strong.length, r: avg(strong) }, rest: { n: rest.length, r: avg(rest) } };
}

/** How often an observation was ticked on losers and on winners; it "separates" when losers have it far more often. */
export function tally(o: Observation, losers: StandardTrade[], winners: StandardTrade[]) {
  const l = losers.filter((t) => o.on.includes(t.id)).length;
  const w = winners.filter((t) => o.on.includes(t.id)).length;
  const lp = losers.length ? l / losers.length : 0;
  const wp = winners.length ? w / winners.length : 0;
  return { l, w, lp, wp, verdict: lp - wp >= 0.4 ? 'separates' : Math.abs(lp - wp) < 0.2 ? 'none' : 'leaning' } as const;
}

export const averageR = avg;
