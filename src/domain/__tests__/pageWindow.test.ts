import { describe, expect, it } from 'vitest';
import { sizeFromCorner } from '../../ui/PageWindow';

describe('sizeFromCorner', () => {
  it('sizes the centred page to twice the corner distance from the middle, from any corner', () => {
    expect(sizeFromCorner(1120, 800, 1440, 900)).toEqual({ w: 800, h: 700 });
    expect(sizeFromCorner(320, 100, 1440, 900)).toEqual({ w: 800, h: 700 });
  });
  it('keeps the page between its minimum and the screen', () => {
    expect(sizeFromCorner(720, 450, 1440, 900)).toEqual({ w: 420, h: 360 });
    expect(sizeFromCorner(5000, -400, 1440, 900)).toEqual({ w: 1424, h: 884 });
  });
});
