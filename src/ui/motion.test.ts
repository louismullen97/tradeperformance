import { describe, expect, it } from 'vitest';
import { formatLike, lastFigure, parseFigure, rememberFigure } from './motion';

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

describe('count-up memory', () => {
  it('remembers the last figure per stat, so an unchanged one does not count again', () => {
    const m = new Map<string, string>();
    globalThis.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as Storage;
    expect(lastFigure('#/overview|Net R')).toBeUndefined();
    rememberFigure('#/overview|Net R', 12.5);
    rememberFigure('#/journal|Net R', 3);
    expect(lastFigure('#/overview|Net R')).toBe(12.5);
    expect(lastFigure('#/journal|Net R')).toBe(3);
  });
});
