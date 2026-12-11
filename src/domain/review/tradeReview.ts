import type { StandardTrade, TradeFieldValue } from '../trades/types';

/**
 * Where a trade is in the review process:
 *   pending  – logged, post-trade assessment not done yet
 *   ready    – assessed (review rating + at least one post-trade tag), waiting for the weekly review
 *   reviewed – included in a published weekly review
 * Tradelens works this out from the trade itself and mirrors it to the
 * journal's "Review Status" column, so it never has to be set by hand.
 */
export type ReviewState = 'pending' | 'ready' | 'reviewed';

export const REVIEW_STATUS: Record<ReviewState, string> = {
  pending: 'Pending review',
  ready: 'Ready for weekly review',
  reviewed: 'Reviewed',
};

/** Fields filled in before the trade, and after it. */
export const PRE_TRADE = ['pre_positive_tags', 'pre_negative_tags', 'pre_psychology_tags', 'technical_tags', 'psychology_tags'] as const;
export const POST_TRADE_TAGS = ['post_positive_tags', 'post_negative_tags', 'post_psychology_tags', 'behaviour_tags', 'technical_review_tags', 'psychology_review_tags'] as const;

const filled = (v: TradeFieldValue | undefined) => (Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== '');

export function reviewState(t: StandardTrade): ReviewState {
  if (String(t.optional.review_status ?? '').trim().toLowerCase() === 'reviewed') return 'reviewed';
  const assessed = filled(t.optional.review_rating) && POST_TRADE_TAGS.some((k) => filled(t.optional[k]));
  return assessed ? 'ready' : 'pending';
}

/** The Review Status value to store after an edit, or null if it's already right. */
export function statusChange(t: StandardTrade): string | null {
  const label = REVIEW_STATUS[reviewState(t)];
  return t.optional.review_status === label ? null : label;
}

export interface ReviewProgress {
  total: number;
  pending: number;
  ready: number;
  reviewed: number;
}

export function reviewProgress(trades: StandardTrade[]): ReviewProgress {
  const p: ReviewProgress = { total: trades.length, pending: 0, ready: 0, reviewed: 0 };
  for (const t of trades) p[reviewState(t)]++;
  return p;
}

const PUBLISHED_KEY = 'tradelens.reviewsPublished.v1';

/** Periods (plan keys) whose review has been published to Notion from this browser. */
export function publishedReviews(storage: Storage | undefined = globalThis.localStorage): Set<string> {
  try {
    return new Set(JSON.parse(storage?.getItem(PUBLISHED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

export function markPublished(key: string, storage: Storage | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(PUBLISHED_KEY, JSON.stringify([...publishedReviews(storage), key]));
  } catch {
    /* optional */
  }
}
