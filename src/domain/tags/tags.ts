import type { Dimension } from '../analytics/dimensions';
import { CUSTOM_TAG_PREFIX } from '../import/importService';
import { isMissed } from '../trades/status';
import type { StandardTrade } from '../trades/types';

/**
 * One place that knows how a trade's tags are organised, before and after the trade:
 *
 *   Positive technicals – chart reasons that support the trade (pre) / what you did well technically (post).
 *   Negative technicals – chart reasons against it (pre) / technical mistakes (post).
 *   Psychology          – how you felt (pre) / how you behaved and felt during it (post). Has a tone.
 *   Other / Custom      – the generic "Tags" column and any other multi-select column.
 *
 * Journals without the six new columns are read from their older ones: Technical and
 * Technical review split into positive and negative by tone; Psychology stays pre-trade;
 * Behaviour and Psychology review become post-trade psychology; old Positive/Negative tags
 * fold in too. Missed reasons that describe behaviour (Hesitation, Fear after a loss) count
 * as post-trade psychology, so one flag shows its cost across taken and missed trades.
 */

export type TagTone = 'good' | 'bad' | 'neutral';

/** The six tag columns, as field keys. */
export const PRE_TAG_FIELDS = ['pre_positive_tags', 'pre_negative_tags', 'pre_psychology_tags'] as const;
export const POST_TAG_FIELDS = ['post_positive_tags', 'post_negative_tags', 'post_psychology_tags'] as const;
export const TAG_FIELDS = [...PRE_TAG_FIELDS, ...POST_TAG_FIELDS] as const;
/** The columns they replace. */
export const OLD_TAG_FIELDS = ['technical_tags', 'psychology_tags', 'behaviour_tags', 'technical_review_tags', 'psychology_review_tags', 'positive_tags', 'negative_tags'] as const;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Spellings seen in journals → the canonical behaviour name. */
const BEHAVIOUR_ALIASES: Record<string, string> = Object.fromEntries(
  (
    [
      ['Followed plan', ['followedplan', 'followedtheplan', 'followedmyplan', 'followedrules', 'stucktoplan', 'maxtradesreached']],
      ['Patient', ['patient', 'patience', 'waitedforconfirmation']],
      ['Managed well', ['managedwell', 'wellmanaged', 'goodmanagement']],
      ['Calm', ['calm', 'feltcalm']],
      ['Hesitation', ['hesitation', 'hesitant', 'hesitated', 'fearafteraloss']],
      ['FOMO entry', ['fomoentry', 'fomo', 'chased', 'chasedentry']],
      ['Revenge trading', ['revengetrading', 'revengetrade', 'revenge']],
      ['Impulsive', ['impulsive', 'impulsiveentry', 'impulse']],
      ['Moved stop', ['movedstop', 'movedsl', 'movedmystop', 'movedstoploss']],
      ['Early exit', ['earlyexit', 'exitedearly', 'closedearly', 'cutwinnerearly']],
    ] as [string, string[]][]
  ).flatMap(([canonical, keys]) => keys.map((k) => [k, canonical])),
);

/** The canonical behaviour name for a value, or null if it isn't a known behaviour. */
export function canonicalBehaviour(value: string): string | null {
  return BEHAVIOUR_ALIASES[norm(value)] ?? null;
}

const set = (xs: string[]) => new Set(xs.map(norm));
const PSYCH_GOOD = set(['Felt calm', 'Calm', 'Patient', 'Confident', 'Focused', 'Followed plan', 'Managed well', 'Stayed disciplined', 'Accepted the outcome']);
const PSYCH_BAD = set([
  'Fear of losing', 'FOMO', 'FOMO entry', 'Hesitant', 'Hesitation', 'Frustrated', 'Overconfident', 'Distracted', 'Revenge trading', 'Impulsive', 'Moved stop',
  'Early exit', 'Overthought it', 'Let emotion drive', 'Premature Entry', 'Manual Close (Poor)', 'Emotion', 'Fear after a loss',
]);
const TECH_BAD = set(['Closed outside of structure', 'weak 2nd base', 'Early entry', 'Poor SL placement', 'Against HTF trend', 'Poor entry location']);
/** Words that make an unlisted tag a negative. */
const BAD_WORDS = /\b(poor|weak|against|early|late|bad|missed|outside|chas\w*|premature|wrong|counter\w*|fear\w*|fomo|hesita\w*|frustrat\w*|distract\w*|revenge|impuls\w*|moved|emotion\w*|anxious|greed\w*|tilt\w*|rush\w*|over\w*|impatien\w*|nervous|bored|tired|stress\w*|angry|panic\w*|no|not)\b/i;
const GOOD_WORDS = /\b(calm\w*|patien\w*|confiden\w*|disciplin\w*|followed|accept\w*|focus\w*|good|strong|clean|clear)\b/i;

/** Tone of a psychology tag: good habits and states, mistakes, or neither. */
/** A known feeling (Calm, FOMO…), wherever it was tagged: keeps feelings out of technical lists. */
export const isFeeling = (tag: string) => PSYCH_GOOD.has(norm(tag)) || PSYCH_BAD.has(norm(tag));

export function psychologyTone(tag: string): TagTone {
  const k = norm(tag);
  if (PSYCH_GOOD.has(k)) return 'good';
  if (PSYCH_BAD.has(k)) return 'bad';
  return BAD_WORDS.test(tag) ? 'bad' : GOOD_WORDS.test(tag) ? 'good' : 'neutral';
}

/** Whether a technical tag from an older single Technical column reads as a positive or a negative. */
export function technicalTone(tag: string): 'good' | 'bad' {
  return TECH_BAD.has(norm(tag)) || BAD_WORDS.test(tag) ? 'bad' : 'good';
}

const list = (t: StandardTrade, key: string): string[] => {
  const v = t.optional[key];
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && !!x.trim());
  if (typeof v === 'string' && v.trim()) return v.split(/\s*,\s*/).filter(Boolean);
  return [];
};
const uniq = (xs: string[]) => [...new Set(xs)];

export interface TradeTags {
  prePositive: string[];
  preNegative: string[];
  prePsychology: string[];
  postPositive: string[];
  postNegative: string[];
  postPsychology: string[];
  other: string[];
  /** Custom multi-select columns, keyed by column name. */
  custom: Record<string, string[]>;
}

/** True when the trade's journal has the six new tag columns (mapped columns are always present, even empty). */
export const hasNewTags = (t: StandardTrade) => TAG_FIELDS.some((k) => k in t.optional);

/** The six groups worked out from a journal's older columns: what a migration writes. */
export function fromOldTags(t: StandardTrade): Omit<TradeTags, 'other' | 'custom'> {
  const out = { prePositive: [] as string[], preNegative: [] as string[], prePsychology: list(t, 'psychology_tags'), postPositive: [] as string[], postNegative: [] as string[], postPsychology: [] as string[] };
  for (const v of list(t, 'technical_tags')) (technicalTone(v) === 'good' ? out.prePositive : out.preNegative).push(v);
  for (const v of list(t, 'technical_review_tags')) (technicalTone(v) === 'good' ? out.postPositive : out.postNegative).push(v);
  for (const v of [...list(t, 'behaviour_tags'), ...list(t, 'psychology_review_tags')]) out.postPsychology.push(canonicalBehaviour(v) ?? v);
  for (const v of list(t, 'positive_tags')) (canonicalBehaviour(v) ? out.postPsychology : out.prePositive).push(canonicalBehaviour(v) ?? v);
  for (const v of list(t, 'negative_tags')) (canonicalBehaviour(v) ? out.postPsychology : out.postNegative).push(canonicalBehaviour(v) ?? v);
  return out;
}

const cache = new WeakMap<StandardTrade, TradeTags>();

export function tagsOf(t: StandardTrade): TradeTags {
  const hit = cache.get(t);
  if (hit) return hit;
  const g = hasNewTags(t)
    ? {
        prePositive: list(t, 'pre_positive_tags'), preNegative: list(t, 'pre_negative_tags'), prePsychology: list(t, 'pre_psychology_tags'),
        postPositive: list(t, 'post_positive_tags'), postNegative: list(t, 'post_negative_tags'), postPsychology: list(t, 'post_psychology_tags'),
      }
    : fromOldTags(t);
  if (isMissed(t)) for (const reason of list(t, 'missed_reason')) if (canonicalBehaviour(reason)) g.postPsychology = [...g.postPsychology, canonicalBehaviour(reason)!];
  const custom: Record<string, string[]> = {};
  for (const key of Object.keys(t.optional)) {
    if (key.startsWith(CUSTOM_TAG_PREFIX)) custom[key.slice(CUSTOM_TAG_PREFIX.length)] = list(t, key);
  }
  const out: TradeTags = {
    prePositive: uniq(g.prePositive), preNegative: uniq(g.preNegative), prePsychology: uniq(g.prePsychology),
    postPositive: uniq(g.postPositive), postNegative: uniq(g.postNegative), postPsychology: uniq(g.postPsychology),
    other: uniq(list(t, 'tags')),
    custom,
  };
  cache.set(t, out);
  return out;
}

const psych = (x: TradeTags) => uniq([...x.prePsychology, ...x.postPsychology]);

/** Positives on a trade: positive technicals before and after, plus good psychology. */
export function goodTagsOf(t: StandardTrade): string[] {
  const x = tagsOf(t);
  return uniq([...x.prePositive, ...x.postPositive, ...psych(x).filter((p) => psychologyTone(p) === 'good')]);
}

/** Negatives on a trade: negative technicals before and after, plus mistakes in psychology. */
export function badTagsOf(t: StandardTrade): string[] {
  const x = tagsOf(t);
  return uniq([...x.preNegative, ...x.postNegative, ...psych(x).filter((p) => psychologyTone(p) === 'bad')]);
}

export type TagGroupKind = 'positive' | 'negative' | 'psychology' | 'other' | 'custom' | 'rating';

export interface TagGroup extends Dimension {
  kind: TagGroupKind;
}

const RATING: TagGroup = {
  key: 'execution_rating',
  label: 'Trade rating',
  kind: 'rating',
  values: (t) => (typeof t.optional.execution_rating === 'number' ? [`${Math.round(t.optional.execution_rating)}/5`] : []),
  order: ['5/5', '4/5', '3/5', '2/5', '1/5'],
};

const FIXED: TagGroup[] = [
  // One set of technicals (pre and post read together, as the trade page tags them), then management, then psychology before / during / after.
  { key: 'pre_positive', label: 'Positive technicals', kind: 'positive', values: (t) => uniq([...tagsOf(t).prePositive, ...tagsOf(t).postPositive]) },
  { key: 'pre_negative', label: 'Negative technicals', kind: 'negative', values: (t) => uniq([...tagsOf(t).preNegative, ...tagsOf(t).postNegative]) },
  { key: 'additional', label: 'Additional', kind: 'other', values: (t) => list(t, 'additional_tags') },
  { key: 'management', label: 'Management', kind: 'other', values: (t) => list(t, 'management_tags') },
  { key: 'pre_psychology', label: 'Psychology before', kind: 'psychology', values: (t) => tagsOf(t).prePsychology },
  { key: 'during_psychology', label: 'Psychology during', kind: 'psychology', values: (t) => list(t, 'during_psychology_tags') },
  { key: 'post_psychology', label: 'Psychology after', kind: 'psychology', values: (t) => tagsOf(t).postPsychology },
  { key: 'other_tags', label: 'Other tags', kind: 'other', values: (t) => tagsOf(t).other },
];

/** Group keys saved before the restructure (focus areas, links) → the groups that now hold those tags. */
const OLD_GROUPS: Record<string, string[]> = {
  behaviour: ['post_psychology'],
  technical: ['pre_positive', 'pre_negative'],
  psychology: ['pre_psychology'],
  technical_review: ['pre_positive', 'pre_negative'],
  // Pre and post technicals are one group now.
  post_positive: ['pre_positive'],
  post_negative: ['pre_negative'],
  psychology_review: ['post_psychology'],
};

/**
 * Every tag group with data in these trades, in a stable order: pre-trade,
 * post-trade, other, then custom columns (alphabetical), then
 * optionally the trade rating.
 */
export function tagGroups(trades: StandardTrade[], opts: { rating?: boolean } = {}): TagGroup[] {
  const customNames = new Set<string>();
  for (const t of trades) for (const name of Object.keys(tagsOf(t).custom)) customNames.add(name);
  const custom: TagGroup[] = [...customNames].sort((a, b) => a.localeCompare(b)).map((name) => ({
    key: `custom:${name}`,
    label: name,
    kind: 'custom',
    values: (t) => tagsOf(t).custom[name] ?? [],
  }));
  const all = [...FIXED, ...custom, ...(opts.rating ? [RATING] : [])];
  return all.filter((g) => trades.some((t) => g.values(t).length > 0));
}

/** A Lab column of results ("Outcome", "Playout"): shown on the trade, never analysed as a reason to enter. */
export const isOutcome = (g: { kind?: string; label: string }) => g.kind === 'custom' && /^(outcome|playout|results?)\b/i.test(g.label);
/** Management, read during the trade: its own tab, kept apart from entry reasons. */
export const isManagement = (g: { kind?: string; label: string }) => g.kind === 'custom' && /^management/i.test(g.label);
/** Tag groups that can explain a result: every group but outcomes. */
export const analysedTagGroups = (trades: StandardTrade[], opts: { rating?: boolean } = {}) => tagGroups(trades, opts).filter((g) => !isOutcome(g));

/** Look up any tag group by key, even if absent from the current trades. */
export function tagGroup(key: string): TagGroup {
  if (key === RATING.key) return RATING;
  const fixed = FIXED.find((g) => g.key === key);
  if (fixed) return fixed;
  const old = OLD_GROUPS[key]?.map((k) => FIXED.find((g) => g.key === k)!);
  if (old) return { ...old[0], key, values: (t) => uniq(old.flatMap((g) => g.values(t))) };
  const name = key.replace(/^custom:/, '');
  return { key, label: name, kind: 'custom', values: (t) => tagsOf(t).custom[name] ?? [] };
}

/** Tone of a tag within its group, for colouring chips. */
export function toneOf(group: TagGroupKind, tag: string): TagTone {
  return group === 'positive' ? 'good' : group === 'negative' ? 'bad' : group === 'psychology' ? psychologyTone(tag) : 'neutral';
}

export interface TagSummarySection {
  title: string;
  tone: TagTone;
  /** [tag, number of trades], most frequent first. */
  items: [string, number][];
}

/**
 * The tag picture for a review period: positives, negatives (taken and missed
 * trades, so a flag shows its full cost), other psychology and any custom columns. Sections with no tags are omitted.
 */
export function tagSummary(taken: StandardTrade[], missed: StandardTrade[], limit = 5): TagSummarySection[] {
  const count = (trades: StandardTrade[], get: (t: StandardTrade) => string[]): [string, number][] => {
    const m = new Map<string, number>();
    for (const t of trades) for (const tag of new Set(get(t))) m.set(tag, (m.get(tag) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);
  };
  const both = [...taken, ...missed];
  const sections: TagSummarySection[] = [
    { title: 'What went well', tone: 'good', items: count(taken, goodTagsOf) },
    { title: 'What to work on', tone: 'bad', items: count(both, badTagsOf) },
    { title: 'Psychology', tone: 'neutral', items: count(both, (t) => psych(tagsOf(t)).filter((p) => psychologyTone(p) === 'neutral')) },
    ...tagGroups(taken)
      .filter((g) => g.kind === 'custom' || g.kind === 'other')
      .map((g): TagSummarySection => ({ title: g.label, tone: 'neutral', items: count(taken, g.values) })),
  ];
  return sections.filter((s) => s.items.length);
}
