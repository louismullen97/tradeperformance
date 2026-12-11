import { describe, expect, it } from 'vitest';
import { formatLike, parseFigure } from './motion';

describe('count-up figures', () => {
  it('keeps sign, decimals, commas and units while counting', () => {
    const r = parseFigure('+12.34R')!;
    expect(r).toMatchObject({ n: 12.34, decimals: 2, plus: true, after: 'R' });
    expect(formatLike(r, -3.2)).toBe('−3.20R');
    expect(formatLike(r, 0)).toBe('0.00R');
    expect(formatLike(r, 5)).toBe('+5.00R');
    const big = parseFigure('−1,250')!;
    expect(big.n).toBe(-1250);
    expect(formatLike(big, 999.6)).toBe('1,000');
    expect(formatLike(parseFigure('65%')!, 32.4)).toBe('32%');
    expect(parseFigure('—')).toBeNull();
    expect(parseFigure('1.8 : 1')).toMatchObject({ n: 1.8, after: ' : 1' });
  });
});
