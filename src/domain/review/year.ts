import { tagsOf } from '../tags/tags';
import { isMissed, isOpen, isTaken } from '../trades/status';
import type { StandardTrade } from '../trades/types';

/** The 2026-style year review: data checks, the year by month and quarter, each setup's edge, and what-if rules. */

const text = (t: StandardTrade, k: string) => (typeof t.optional[k] === 'string' ? (t.optional[k] as string).trim() : '');
const arr = (t: StandardTrade, k: string) => (Array.isArray(t.optional[k]) ? (t.optional[k] as string[]) : []);
const sum = (ts: StandardTrade[]) => round(ts.reduce((a, t) => a + t.result_r, 0));
const round = (n: number) => Math.round(n * 100) / 100;
const wins = (ts: StandardTrade[]) => ts.filter((t) => t.result_r > 0);
const losses = (ts: StandardTrade[]) => ts.filter((t) => t.result_r < 0);

/** Before-entry warnings: the only tags a "skip" rule can use, since you see them before you're in. */
export const preNegative = (t: StandardTrade) => tagsOf(t).preNegative;
/** After entry: how it was managed and what went wrong after. These lead to management rules. */
export const afterNegative = (t: StandardTrade) => [...new Set([...tagsOf(t).postNegative, ...arr(t, 'management_tags')])];
const goodPre = (t: StandardTrade) => tagsOf(t).prePositive;
const anyTag = (t: StandardTrade) => {
  const x = tagsOf(t);
  return [x.prePositive, x.preNegative, x.prePsychology, x.postPositive, x.postNegative, x.postPsychology, x.other, arr(t, 'management_tags')].some((l) => l.length > 0);
};

export const inYear = (trades: StandardTrade[], year: number) => trades.filter((t) => t.trade_date.startsWith(`${year}-`));

// ── 1. Data check ───────────────────────────────────────────────────────

export interface Gap {
  key: string;
  label: string;
  side: 'taken' | 'missed';
  trades: StandardTrade[];
}

/** What a missed trade still needs for a full review (the year review's checks): empty when it's complete. */
export function missedGaps(t: StandardTrade): string[] {
  return [
    !anyTag(t) && 'tags',
    !t.setup?.trim() && 'setup',
    !text(t, 'missed_reason') && !arr(t, 'missed_reason').length && 'missed reason',
    !t.result_r && 'result',
  ].filter((x): x is string => !!x);
}

export function dataGaps(trades: StandardTrade[]): Gap[] {
  const taken = trades.filter(isTaken);
  const missed = trades.filter(isMissed);
  const g = (key: string, label: string, side: Gap['side'], ts: StandardTrade[]): Gap => ({ key, label, side, trades: ts });
  return [
    g('taken-tags', 'Taken trades with no tags', 'taken', taken.filter((t) => !anyTag(t))),
    g('taken-setup', 'Taken trades with no setup', 'taken', taken.filter((t) => !t.setup?.trim())),
    g('taken-tf', 'Taken trades with no timeframe', 'taken', taken.filter((t) => !text(t, 'timeframe'))),
    g('open', 'Trades still marked Open', 'taken', trades.filter(isOpen)),
    g('missed-tags', 'Missed trades with no tags', 'missed', missed.filter((t) => missedGaps(t).includes('tags'))),
    g('missed-setup', 'Missed trades with no setup', 'missed', missed.filter((t) => missedGaps(t).includes('setup'))),
    g('missed-reason', 'Missed trades with no missed reason', 'missed', missed.filter((t) => missedGaps(t).includes('missed reason'))),
    g('missed-r', 'Missed trades with no result (0R)', 'missed', missed.filter((t) => missedGaps(t).includes('result'))),
  ];
}

/** Share of trades on a side with no gap at all. */
export function coverage(trades: StandardTrade[], gaps: Gap[], side: Gap['side']) {
  const all = trades.filter(side === 'taken' ? (t) => isTaken(t) || isOpen(t) : isMissed);
  const bad = new Set(gaps.filter((g) => g.side === side).flatMap((g) => g.trades.map((t) => t.id)));
  return { total: all.length, complete: all.length - bad.size, pct: all.length ? (all.length - bad.size) / all.length : 1 };
}

// ── 2. The year at a glance ─────────────────────────────────────────────

export interface Slice {
  label: string;
  n: number;
  r: number;
  winRate: number | null;
}
const slice = (label: string, ts: StandardTrade[]): Slice => {
  const decided = wins(ts).length + losses(ts).length;
  return { label, n: ts.length, r: sum(ts), winRate: decided ? wins(ts).length / decided : null };
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (t: StandardTrade) => Number(t.trade_date.slice(5, 7)) - 1;

export const byMonth = (taken: StandardTrade[]) => MONTHS.map((m, i) => slice(m, taken.filter((t) => monthOf(t) === i)));
export const byQuarter = (taken: StandardTrade[]) => [0, 1, 2, 3].map((q) => slice(`Q${q + 1}`, taken.filter((t) => Math.floor(monthOf(t) / 3) === q)));
/** Months with fewer trades than this are "before full data", and quarters are called partial. */
export const THIN_MONTH = 5;

export interface Change {
  up: boolean;
  text: string;
}

/** Sudden rises and drops worth a look: a setup's trade count quarter on quarter, and losing months. */
export function changes(taken: StandardTrade[], missed: StandardTrade[]): Change[] {
  const out: Change[] = [];
  const setups = [...new Set(taken.map((t) => t.setup).filter(Boolean))];
  const q = (ts: StandardTrade[], i: number) => ts.filter((t) => Math.floor(monthOf(t) / 3) === i);
  for (const s of setups) {
    const mine = taken.filter((t) => t.setup === s);
    const mineMissed = missed.filter((t) => t.setup === s);
    for (let i = 1; i < 4; i++) {
      const a = q(mine, i - 1).length, b = q(mine, i).length;
      if (Math.max(a, b) < 5 || !a || Math.abs(b - a) / a < 0.5) continue;
      const m = q(mineMissed, i).length - q(mineMissed, i - 1).length;
      out.push({ up: b > a, text: `Q${i + 1}: ${s} trades ${b > a ? 'rose' : 'fell'} ${Math.round((Math.abs(b - a) / a) * 100)}% on Q${i} (${a} → ${b})${!(b > a) && m > 0 ? `, while missed ${s} rose by ${m}` : ''}.` });
    }
  }
  for (const m of byMonth(taken)) if (m.n >= THIN_MONTH && m.r < 0) out.push({ up: false, text: `${m.label} was a losing month: ${m.n} trades, ${fmt(m.r)}.` });
  const qs = byQuarter(taken).filter((x) => x.n >= 10);
  const best = qs.sort((a, b) => b.r / b.n - a.r / a.n)[0];
  if (best && qs.length > 1) out.push({ up: true, text: `${best.label} was the best quarter per trade (${fmt(best.r / best.n)} over ${best.n} trades).` });
  return out;
}
const fmt = (r: number) => `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(1)}R`;

// ── 3. Setups ───────────────────────────────────────────────────────────

export interface LossTag {
  tag: string;
  kind: 'pre' | 'after';
  losers: number;
  rLost: number;
  /** How much more often it shows on losers than winners (share vs share). */
  lift: number | null;
}

export interface WhatIf {
  id: string;
  text: string;
  kind: 'pre' | 'after' | 'take';
  setup: string;
  /** Skip rules: the losers it avoids and winners it gives up. Take rules: the missed trades it would have taken. */
  avoidL: number;
  avoidR: number;
  lostW: number;
  lostR: number;
  /** R this rule would have added to the year. */
  net: number;
  n: number;
}

export interface SetupReport {
  setup: string;
  n: number;
  winRate: number | null;
  won: number;
  lost: number;
  net: number;
  edge: Record<'Timeframe' | 'Session', Slice[]>;
  lossTags: LossTag[];
  whatIfs: WhatIf[];
}

/** Rules must come from enough trades to mean anything. */
export const MIN_RULE = 3;

const groupBy = (ts: StandardTrade[], key: (t: StandardTrade) => string) => {
  const m = new Map<string, StandardTrade[]>();
  for (const t of ts) {
    const k = key(t);
    if (k) m.set(k, [...(m.get(k) ?? []), t]);
  }
  return [...m].map(([k, v]) => slice(k, v)).sort((a, b) => b.r - a.r);
};

const skip = (setup: string, id: string, text: string, kind: WhatIf['kind'], hit: StandardTrade[]): WhatIf => ({
  id: `${setup}:${id}`, text, kind, setup, n: hit.length,
  avoidL: losses(hit).length, avoidR: sum(losses(hit)), lostW: wins(hit).length, lostR: sum(wins(hit)), net: round(-sum(hit)),
});

export function setupReport(taken: StandardTrade[], setup: string): SetupReport {
  const ts = taken.filter((t) => t.setup === setup);
  const L = losses(ts), W = wins(ts);
  const tagsOn = (f: (t: StandardTrade) => string[]) => [...new Set(ts.flatMap(f))];
  const lossTags: LossTag[] = [
    ...tagsOn(preNegative).map((tag) => [tag, 'pre', preNegative] as const),
    ...tagsOn(afterNegative).map((tag) => [tag, 'after', afterNegative] as const),
  ]
    .map(([tag, kind, f]) => {
      const l = L.filter((t) => f(t).includes(tag)), w = W.filter((t) => f(t).includes(tag));
      const ls = L.length ? l.length / L.length : 0, ws = W.length ? w.length / W.length : 0;
      return { tag, kind, losers: l.length, rLost: sum(l), lift: ws ? round(ls / ws) : l.length ? null : 0 };
    })
    .filter((x) => x.losers > 0)
    .sort((a, b) => a.rLost - b.rLost)
    .slice(0, 8);

  const rules: WhatIf[] = [];
  const pre = tagsOn(preNegative);
  for (const tag of pre) rules.push(skip(setup, `pre:${tag}`, `Skip ${setup} when tagged ${tag}`, 'pre', ts.filter((t) => preNegative(t).includes(tag))));
  const single = new Map(rules.map((r, i) => [pre[i], r.net]));
  // A pair of tags only when it beats each tag on its own.
  for (let i = 0; i < pre.length; i++)
    for (let j = i + 1; j < pre.length; j++) {
      const r = skip(setup, `pair:${pre[i]}+${pre[j]}`, `Skip ${setup} when tagged ${pre[i]} + ${pre[j]}`, 'pre', ts.filter((t) => preNegative(t).includes(pre[i]) && preNegative(t).includes(pre[j])));
      if (r.net > Math.max(single.get(pre[i])!, single.get(pre[j])!)) rules.push(r);
    }
  for (const [label, key] of [['timeframe', 'timeframe'], ['session', 'trading_session']] as const)
    for (const v of [...new Set(ts.map((t) => text(t, key)).filter(Boolean))]) rules.push(skip(setup, `${key}:${v}`, `Skip ${setup} on ${v}${label === 'session' ? ' session' : ' entries'}`, 'pre', ts.filter((t) => text(t, key) === v)));
  // After entry you can't skip, but you can cut a trade early: count the losses it would have saved, at best break-even.
  for (const tag of tagsOn(afterNegative)) {
    const l = L.filter((t) => afterNegative(t).includes(tag));
    if (l.length) rules.push({ ...skip(setup, `after:${tag}`, `Cut to break-even on ${tag}`, 'after', l), lostW: 0, lostR: 0, net: round(-sum(l)) });
  }
  const whatIfs = rules
    .filter((r) => r.n >= MIN_RULE && r.net > 0 && r.n < ts.length)
    .sort((a, b) => b.net - a.net)
    .slice(0, 6);
  return {
    setup, n: ts.length, winRate: W.length + L.length ? W.length / (W.length + L.length) : null, won: sum(W), lost: sum(L), net: sum(ts),
    edge: { Timeframe: groupBy(ts, (t) => text(t, 'timeframe')), Session: groupBy(ts, (t) => text(t, 'trading_session')) },
    lossTags, whatIfs,
  };
}

export const setupsOf = (ts: StandardTrade[]) => [...new Set(ts.map((t) => t.setup).filter(Boolean))].sort((a, b) => ts.filter((t) => t.setup === b).length - ts.filter((t) => t.setup === a).length);

// ── 4. Missed trades ────────────────────────────────────────────────────

export interface MissedReport {
  n: number;
  /** R the missed winners would have made (hypothetical). */
  left: number;
  net: number;
  reasons: Slice[];
  setups: Slice[];
  whatIfs: WhatIf[];
}

const reasonOf = (t: StandardTrade) => text(t, 'missed_reason') || arr(t, 'missed_reason')[0] || '';

export function missedReport(missed: StandardTrade[]): MissedReport {
  const rules: WhatIf[] = [];
  for (const setup of setupsOf(missed)) {
    const ms = missed.filter((t) => t.setup === setup);
    for (const tag of [...new Set(ms.flatMap(goodPre))]) {
      const hit = ms.filter((t) => goodPre(t).includes(tag));
      rules.push({ id: `${setup}:take:${tag}`, text: `Take ${setup} when tagged ${tag}`, kind: 'take', setup, n: hit.length, avoidL: 0, avoidR: 0, lostW: losses(hit).length, lostR: sum(losses(hit)), net: sum(hit) });
    }
  }
  return {
    n: missed.length, left: sum(wins(missed)), net: sum(missed),
    reasons: groupBy(missed, reasonOf),
    setups: groupBy(missed, (t) => t.setup),
    whatIfs: rules.filter((r) => r.n >= MIN_RULE && r.net > 0).sort((a, b) => b.net - a.net).slice(0, 6),
  };
}

// ── Which year, and when to show it ─────────────────────────────────────

/** The year to review: from 15 December it's this year, through January last year; otherwise the last full year. */
export function reviewYear(today: string) {
  const y = Number(today.slice(0, 4));
  return today.slice(5) >= '12-15' ? y : y - 1;
}
export const inReviewWindow = (today: string) => today.slice(5) >= '12-15' || today.slice(5, 7) === '01';
