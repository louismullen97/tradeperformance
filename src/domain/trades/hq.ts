import type { StandardTrade } from './types';

/** High-quality: enough confluence to make sense and repeat (rating 3.5+), and not graded Invalid. */
export const HQ_RATING = 3.5;
export function isHQ(t: StandardTrade): boolean {
  const rating = Number(t.optional.execution_rating);
  const grade = t.optional.trade_grade;
  return rating >= HQ_RATING && !(typeof grade === 'string' && /invalid/i.test(grade));
}
