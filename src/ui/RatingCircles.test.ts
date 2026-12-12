import { describe, expect, it } from 'vitest';
import { circleFill } from './RatingCircles';

describe('rating circles', () => {
  it('fills whole and half circles', () => {
    expect([1, 2, 3, 4, 5].map((n) => circleFill(3.5, n))).toEqual([100, 100, 100, 50, 0]);
    expect([1, 2, 3, 4, 5].map((n) => circleFill(null, n))).toEqual([0, 0, 0, 0, 0]);
    expect(circleFill(0.5, 1)).toBe(50);
  });
});
