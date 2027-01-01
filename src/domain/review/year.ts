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
  return [x.prePositive, x.preNegative, x.prePsychology, x.postPositive, x.postNegative, x.postPsychology, x.other, arr(t, 'management_tags'), arr(t, 'additional_tags')].some((l) => l.length > 0);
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
    // A result of 0R is a real outcome (break-even), so the result isn't checked.
    !text(t, 'missed_reason') && !arr(t, 'missed_reason').length && 'missed reason',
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

// ── Rules: how sure, and what they'd really have done ───────────────────
/** A rule needs at least this many trades, and at least 10% of the trades it's judged on. */
export const MIN_RULE = 8;
export const minFor = (scope: number) => Math.max(MIN_RULE, Math.ceil(scope * 0.1));
/** Cutting early saves part of a loss, not all of it: a cut loser is counted at this. */
export const CUT_AT = -0.4;
/** "Size up" rules are counted at this much more risk. */
export const SIZE_UP = 1.5;

export interface WhatIf {
  id: string;
  text: string;
  /** pre: skip before entry · after: cut early · lean: size up · take: take missed trades. */
  kind: 'pre' | 'after' | 'lean' | 'take';
  /** 'All' for rules across every setup. */
  setup: string;
  /** The trades it applies to (taken ones, or missed ones for take rules). */
  ids: string[];
  n: number;
  /** Trades it was judged on. */
  of: number;
  /** Losers it avoids (skip) or saves (cut), and the R they cost. */
  avoidL: number;
  avoidR: number;
  /** Winners it gives up (skip and cut) or missed losers it would have taken (take). */
  lostW: number;
  lostR: number;
  /** R it would have added to the year. */
  net: number;
  /** Still worked in both the earlier and the later half of the year. */
  held: boolean;
  /** Take rules: the share of the hypothetical R that's counted. */
  haircut?: number;
}

const cutR = (r: number) => (r < 0 ? Math.max(r, CUT_AT) : 0);
const effect = (kind: WhatIf['kind'], ts: StandardTrade[], h = 1) =>
  round(kind === 'pre' ? -sum(ts) : kind === 'after' ? ts.reduce((a, t) => a + cutR(t.result_r) - t.result_r, 0) : kind === 'lean' ? (SIZE_UP - 1) * sum(ts) : h * sum(ts));
/** Splits `scope` at its middle date: a rule holds when it adds R in both halves. */
function heldIn(kind: WhatIf['kind'], hit: StandardTrade[], scope: StandardTrade[], h?: number) {
  const dates = scope.map((t) => t.trade_date).sort();
  const mid = dates[Math.floor(dates.length / 2)];
  const early = hit.filter((t) => t.trade_date < mid), late = hit.filter((t) => t.trade_date >= mid);
  return early.length > 0 && late.length > 0 && effect(kind, early, h) > 0 && effect(kind, late, h) > 0;
}
function rule(setup: string, id: string, text: string, kind: WhatIf['kind'], hit: StandardTrade[], scope: StandardTrade[], h?: number): WhatIf {
  const L = losses(hit), W = wins(hit);
  return {
    id: `${setup}:${id}`, text, kind, setup, ids: hit.map((t) => t.id), n: hit.length, of: scope.length,
    avoidL: kind === 'take' ? 0 : L.length, avoidR: kind === 'take' ? 0 : sum(L),
    lostW: kind === 'take' ? L.length : kind === 'lean' ? 0 : W.length, lostR: kind === 'take' ? sum(L) : kind === 'lean' ? 0 : sum(W),
    net: effect(kind, hit, h), held: heldIn(kind, hit, scope, h), ...(h !== undefined ? { haircut: h } : {}),
  };
}
/** Enough trades, adds R, and doesn't just mean "stop trading it". Rules that held in both halves first. */
const keep = (rs: WhatIf[], max = 6) =>
  rs.filter((r) => r.n >= minFor(r.of) && r.net > 0 && (r.kind !== 'pre' || r.n < r.of)).sort((a, b) => Number(b.held) - Number(a.held) || b.net - a.net).slice(0, max);

const groupBy = (ts: StandardTrade[], key: (t: StandardTrade) => string) => {
  const m = new Map<string, StandardTrade[]>();
  for (const t of ts) {
    const k = key(t);
    if (k) m.set(k, [...(m.get(k) ?? []), t]);
  }
  return [...m].map(([k, v]) => slice(k, v)).sort((a, b) => b.r - a.r);
};
export const setupsOf = (ts: StandardTrade[]) => [...new Set(ts.map((t) => t.setup).filter(Boolean))].sort((a, b) => ts.filter((t) => t.setup === b).length - ts.filter((t) => t.setup === a).length);

// ── Risk and behaviour ──────────────────────────────────────────────────
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** A day at or below this sends the next trading day into "after a bad day". */
export const BAD_DAY = -2;
export interface RiskReport {
  maxDrawdown: number;
  longestLosing: number;
  /** R from the five best trades, and their share of the year's net (null when the year lost). */
  top5: number;
  top5Share: number | null;
  afterBadDay: Slice;
  otherDays: Slice;
  busyDays: Slice;
  quietDays: Slice;
  weekdays: Slice[];
  psychology: Slice[];
  /** Label is the risk as stored (format it for display). */
  risk: Slice[];
  rules: WhatIf[];
}
export function riskReport(taken: StandardTrade[]): RiskReport {
  // shortcut: trades have a date but no time, so streaks and drawdown follow date order only; add entry time if it bites.
  const ts = [...taken].sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  let cum = 0, peak = 0, dd = 0, run = 0, longest = 0;
  for (const t of ts) {
    cum += t.result_r;
    peak = Math.max(peak, cum);
    dd = Math.max(dd, peak - cum);
    if (t.result_r < 0) longest = Math.max(longest, ++run);
    else if (t.result_r > 0) run = 0;
  }
  const dates = [...new Set(ts.map((t) => t.trade_date))];
  const dayR = new Map(dates.map((d) => [d, sum(ts.filter((t) => t.trade_date === d))]));
  const dayN = new Map(dates.map((d) => [d, ts.filter((t) => t.trade_date === d).length]));
  const badNext = new Set(dates.filter((_, i) => i > 0 && dayR.get(dates[i - 1])! <= BAD_DAY));
  const after = ts.filter((t) => badNext.has(t.trade_date));
  const top = [...wins(ts)].sort((a, b) => b.result_r - a.result_r).slice(0, 5);
  const net = sum(ts);
  const psych = [...new Set(ts.flatMap((t) => tagsOf(t).prePsychology))];
  const rules = keep([
    rule('All', 'bad-day', `No trades the day after a ${fmt(BAD_DAY)} day`, 'pre', after, ts),
    ...psych.map((tag) => rule('All', `psych:${tag}`, `No trades when tagged ${tag}`, 'pre', ts.filter((t) => tagsOf(t).prePsychology.includes(tag)), ts)),
  ], 4);
  return {
    maxDrawdown: round(dd), longestLosing: longest, top5: sum(top), top5Share: net > 0 ? sum(top) / net : null,
    afterBadDay: slice('Day after a bad day', after), otherDays: slice('Other days', ts.filter((t) => !badNext.has(t.trade_date))),
    busyDays: slice('Days with 3+ trades', ts.filter((t) => dayN.get(t.trade_date)! >= 3)), quietDays: slice('Days with 1–2 trades', ts.filter((t) => dayN.get(t.trade_date)! < 3)),
    weekdays: [1, 2, 3, 4, 5].map((d) => slice(DAYS[d], ts.filter((t) => new Date(`${t.trade_date}T12:00:00Z`).getUTCDay() === d))).filter((s) => s.n),
    psychology: psych.map((tag) => slice(tag, ts.filter((t) => tagsOf(t).prePsychology.includes(tag)))).sort((a, b) => a.r - b.r),
    risk: groupBy(ts, (t) => (t.risk_percentage ? String(t.risk_percentage) : '')).sort((a, b) => Number(a.label) - Number(b.label)),
    rules,
  };
}

// ── What's working ──────────────────────────────────────────────────────
/** Conditions you can see before entry: positive technicals and additional (neutral) tags. */
const conditions = (t: StandardTrade) => [...new Set([...tagsOf(t).prePositive, ...arr(t, 'additional_tags')])];
const confluence = (t: StandardTrade) => tagsOf(t).prePositive.length;
export interface WinTag {
  tag: string;
  n: number;
  perTrade: number;
  /** Per trade on this setup's trades without it. */
  without: number;
  /** How much more often it shows on winners than losers. */
  lift: number | null;
}
export interface Working {
  setup: string;
  n: number;
  perTrade: number;
  winTags: WinTag[];
  confluence: Slice[];
  quality: Slice[];
  rules: WhatIf[];
}
/** High-quality trades (review rating 3.5+) against the rest. */
export function quality(ts: StandardTrade[]): Slice[] {
  const rating = (t: StandardTrade) => (typeof t.optional.review_rating === 'number' ? t.optional.review_rating : null);
  return [
    slice('High quality (3.5+)', ts.filter((t) => (rating(t) ?? -1) >= 3.5)),
    slice('Lower quality', ts.filter((t) => rating(t) !== null && rating(t)! < 3.5)),
    slice('Not rated', ts.filter((t) => rating(t) === null)),
  ].filter((s) => s.n);
}
export function working(taken: StandardTrade[], setup: string): Working {
  const ts = taken.filter((t) => t.setup === setup);
  const W = wins(ts), L = losses(ts);
  const per = (x: StandardTrade[]) => (x.length ? round(sum(x) / x.length) : 0);
  const base = per(ts);
  const tags = [...new Set(ts.flatMap(conditions))];
  const winTags = tags
    .map((tag) => {
      const hit = ts.filter((t) => conditions(t).includes(tag));
      const ws = W.length ? W.filter((t) => conditions(t).includes(tag)).length / W.length : 0;
      const ls = L.length ? L.filter((t) => conditions(t).includes(tag)).length / L.length : 0;
      return { tag, n: hit.length, perTrade: per(hit), without: per(ts.filter((t) => !conditions(t).includes(tag))), lift: ls ? round(ws / ls) : ws ? null : 0 };
    })
    .filter((x) => x.n >= Math.min(minFor(ts.length), Math.max(3, Math.ceil(ts.length / 4))) && x.perTrade > x.without)
    .sort((a, b) => b.perTrade - a.perTrade)
    .slice(0, 8);
  const bucket = (t: StandardTrade) => (confluence(t) <= 1 ? '0–1' : confluence(t) >= 4 ? '4+' : String(confluence(t)));
  const rules: WhatIf[] = [];
  for (const tag of tags) {
    const hit = ts.filter((t) => conditions(t).includes(tag));
    if (per(hit) >= Math.max(base * 1.5, base + 0.3)) rules.push(rule(setup, `lean:${tag}`, `Size up ${setup} when tagged ${tag}`, 'lean', hit, ts));
    rules.push(rule(setup, `only:${tag}`, `Only take ${setup} when tagged ${tag}`, 'pre', ts.filter((t) => !conditions(t).includes(tag)), ts));
  }
  return {
    setup, n: ts.length, perTrade: base, winTags,
    confluence: ['0–1', '2', '3', '4+'].map((b) => slice(`${b} positive tags`, ts.filter((t) => bucket(t) === b))).filter((s) => s.n),
    quality: quality(ts), rules: keep(rules, 4),
  };
}

// ── Setups: where the losses came from ──────────────────────────────────
export interface LossTag {
  tag: string;
  kind: 'pre' | 'after';
  losers: number;
  rLost: number;
  /** How much more often it shows on losers than winners (share vs share). */
  lift: number | null;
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
  const single = new Map<string, number>();
  for (const tag of pre) {
    const r = rule(setup, `pre:${tag}`, `Skip ${setup} when tagged ${tag}`, 'pre', ts.filter((t) => preNegative(t).includes(tag)), ts);
    single.set(tag, r.net);
    rules.push(r);
  }
  // A pair of tags only when it beats each tag on its own.
  for (let i = 0; i < pre.length; i++)
    for (let j = i + 1; j < pre.length; j++) {
      const r = rule(setup, `pair:${pre[i]}+${pre[j]}`, `Skip ${setup} when tagged ${pre[i]} + ${pre[j]}`, 'pre', ts.filter((t) => preNegative(t).includes(pre[i]) && preNegative(t).includes(pre[j])), ts);
      if (r.net > Math.max(single.get(pre[i])!, single.get(pre[j])!)) rules.push(r);
    }
  for (const [label, key] of [['timeframe', 'timeframe'], ['session', 'trading_session']] as const)
    for (const v of [...new Set(ts.map((t) => text(t, key)).filter(Boolean))]) rules.push(rule(setup, `${key}:${v}`, `Skip ${setup} on ${v}${label === 'session' ? ' session' : ' entries'}`, 'pre', ts.filter((t) => text(t, key) === v), ts));
  // After entry you can't skip, but you can cut early: losers saved down to CUT_AT, winners with the same tag cut to 0.
  for (const tag of tagsOn(afterNegative)) rules.push(rule(setup, `after:${tag}`, `Cut ${setup} early on ${tag}`, 'after', ts.filter((t) => afterNegative(t).includes(tag)), ts));
  return {
    setup, n: ts.length, winRate: W.length + L.length ? W.length / (W.length + L.length) : null, won: sum(W), lost: sum(L), net: sum(ts),
    edge: { Timeframe: groupBy(ts, (t) => text(t, 'timeframe')), Session: groupBy(ts, (t) => text(t, 'trading_session')) },
    lossTags, whatIfs: keep(rules),
  };
}

// ── Missed trades ───────────────────────────────────────────────────────
/** Missed reasons outside your control by default (you can flip any in the review). */
const NOT_YOURS = /sleep|asleep|\bwork\b|job|away|travel|not at|offline|meeting|busy|family|holiday|internet|appointment|news/i;
export const reasonOf = (t: StandardTrade) => text(t, 'missed_reason') || arr(t, 'missed_reason')[0] || '';
export const inYourControl = (reason: string, flipped: string[]) => (NOT_YOURS.test(reason) ? flipped.includes(reason) : !flipped.includes(reason));
export interface MissedSetup extends Slice {
  /** Share of the hypothetical R that's counted: a worse entry, and fewer wins if missed trades win more than taken ones. */
  haircut: number;
  takenWin: number | null;
  /** Missed trades win far more often than taken ones: likely only the winners got logged. */
  bias: boolean;
}
export interface MissedReport {
  n: number;
  /** R the missed winners would have made (hypothetical, before the haircut). */
  left: number;
  net: number;
  /** Net hypothetical R of missed trades you could have taken, after the haircut. */
  realistic: number;
  yours: Slice;
  notYours: Slice;
  reasons: (Slice & { yours: boolean })[];
  setups: MissedSetup[];
  whatIfs: WhatIf[];
}
/** `flipped`: reasons you've marked the other way from the default. */
export function missedReport(missed: StandardTrade[], taken: StandardTrade[] = [], flipped: string[] = []): MissedReport {
  const mine = missed.filter((t) => inYourControl(reasonOf(t), flipped));
  const setups: MissedSetup[] = groupBy(missed, (t) => t.setup).map((s) => {
    const tk = slice(s.label, taken.filter((t) => t.setup === s.label));
    const h = round(0.8 * (tk.winRate === null ? 0.5 : s.winRate ? Math.min(1, Math.max(0.3, tk.winRate / s.winRate)) : 1));
    return { ...s, haircut: h, takenWin: tk.winRate, bias: s.n >= 5 && tk.n >= 5 && s.winRate !== null && tk.winRate !== null && s.winRate - tk.winRate > 0.15 };
  });
  const cut = new Map(setups.map((s) => [s.label, s.haircut]));
  const rules: WhatIf[] = [];
  for (const setup of setupsOf(mine)) {
    const ms = mine.filter((t) => t.setup === setup);
    for (const tag of [...new Set(ms.flatMap(goodPre))]) rules.push(rule(setup, `take:${tag}`, `Take ${setup} when tagged ${tag}`, 'take', ms.filter((t) => goodPre(t).includes(tag)), ms, cut.get(setup)));
  }
  return {
    n: missed.length, left: sum(wins(missed)), net: sum(missed),
    realistic: round(mine.reduce((a, t) => a + t.result_r * (cut.get(t.setup) ?? 0.4), 0)),
    yours: slice('In your control', mine), notYours: slice('Not in your control', missed.filter((t) => !mine.includes(t))),
    reasons: groupBy(missed, reasonOf).map((r) => ({ ...r, yours: inYourControl(r.label, flipped) })),
    setups, whatIfs: keep(rules),
  };
}

// ── The 2027 plan: picked rules applied together ────────────────────────
export interface PlanStep {
  label: string;
  delta: number;
}
/** Applies the picked rules to the year at once, each trade counted once: skip, then cut, then size up, then take. */
export function plan(picked: WhatIf[], taken: StandardTrade[], missed: StandardTrade[]): { base: number; steps: PlanStep[]; end: number } {
  const r = new Map(taken.map((t) => [t.id, t.result_r]));
  const total = () => [...r.values()].reduce((a, b) => a + b, 0);
  const base = sum(taken);
  const steps: PlanStep[] = [];
  for (const [kind, label] of [['pre', 'Skip rules'], ['after', 'Cut early'], ['lean', 'Size up']] as const) {
    const before = total();
    for (const id of new Set(picked.filter((w) => w.kind === kind).flatMap((w) => w.ids))) {
      const v = r.get(id);
      if (v === undefined) continue;
      if (kind === 'pre') r.delete(id);
      else r.set(id, kind === 'after' ? cutR(v) : v * SIZE_UP);
    }
    steps.push({ label, delta: round(total() - before) });
  }
  const take = new Map<string, number>();
  for (const w of picked.filter((x) => x.kind === 'take')) for (const id of w.ids) take.set(id, w.haircut ?? 0.4);
  steps.push({ label: 'Take missed trades', delta: round(missed.filter((t) => take.has(t.id)).reduce((a, t) => a + t.result_r * take.get(t.id)!, 0)) });
  return { base, steps, end: round(base + steps.reduce((a, s) => a + s.delta, 0)) };
}

// ── Which year, and when to show it ─────────────────────────────────────

/** The year to review: from 15 December it's this year, through January last year; otherwise the last full year. */
export function reviewYear(today: string) {
  const y = Number(today.slice(0, 4));
  return today.slice(5) >= '12-15' ? y : y - 1;
}
export const inReviewWindow = (today: string) => today.slice(5) >= '12-15' || today.slice(5, 7) === '01';
