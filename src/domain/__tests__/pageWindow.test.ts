import { describe, expect, it } from 'vitest';
import { fitRect } from '../../ui/PageWindow';

describe('page window placement', () => {
  it('keeps the title bar reachable and the window inside the screen', () => {
    expect(fitRect({ x: 2000, y: -50, w: 600, h: 680 }, 1440, 900)).toEqual({ x: 1360, y: 0, w: 600, h: 680 });
    expect(fitRect({ x: -900, y: 890, w: 600, h: 680 }, 1440, 900)).toEqual({ x: -520, y: 854, w: 600, h: 680 });
  });
  it('shrinks a remembered size to fit a smaller screen, but not below the minimum', () => {
    expect(fitRect({ x: 0, y: 0, w: 1400, h: 1000 }, 1024, 700)).toMatchObject({ w: 1008, h: 684 });
    expect(fitRect({ x: 0, y: 0, w: 100, h: 100 }, 1440, 900)).toMatchObject({ w: 380, h: 320 });
  });
});
