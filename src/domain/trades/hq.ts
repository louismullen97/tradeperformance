import type { StandardTrade } from './types';

/** High-quality: any trade not graded Invalid (no rating needed). */
export function isHQ(t: StandardTrade): boolean {
  const grade = t.optional.trade_grade;
  return !(typeof grade === 'string' && /invalid/i.test(grade));
}
