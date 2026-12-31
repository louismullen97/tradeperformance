import { describe, expect, it } from 'vitest';
import type { StandardTrade } from '../trades/types';
import { balance, companions, tally } from './studies';

const t = (id: string, r: number, neg: string[], pos: string[] = []) =>
  ({ id, result_r: r, optional: { pre_negative_tags: ['Chance of developing', ...neg], pre_positive_tags: pos }, source: {} }) as unknown as StandardTrade;
const trades = [t('a', -1, ['weak 2nd base']), t('b', -1, ['weak 2nd base']), t('c', 2, [], ['Strong Impulse', 'H4 weight']), t('d', 1, ['weak 2nd base'], ['Strong Impulse', 'H4 weight'])];

describe('studies', () => {
  it('lists companion tags worst first, leaving out the tag on every trade', () => {
    const c = companions(trades);
    expect(c.map((x) => x.tag)).toEqual(['weak 2nd base', 'Strong Impulse', 'H4 weight']);
    expect(c[0]).toMatchObject({ n: 3, wins: 1, good: false, withoutR: 2 });
    expect(c[0].withR).toBeCloseTo(-1 / 3);
  });
  it('splits by confluence and tallies observations', () => {
    expect(balance(trades)).toEqual({ strong: { n: 2, r: 1.5 }, rest: { n: 2, r: -1 } });
    const o = { id: 'o', text: 'weak wick', on: ['a', 'b'] };
    expect(tally(o, trades.slice(0, 2), trades.slice(2))).toMatchObject({ l: 2, w: 0, verdict: 'separates' });
  });
});
