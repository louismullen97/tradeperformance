import { describe, expect, it } from 'vitest';
import { addHabit, habitScore, habitsOn, removeHabit, toggleHabit, type Habits } from '../habits/habits';

describe('daily habits', () => {
  it('count only between being added and removed, keeping earlier ticks', () => {
    let h: Habits = { items: [], done: {} };
    h = addHabit(h, ' Gym ', '2026-12-07');
    h = addHabit(h, 'gym', '2026-12-07'); // no duplicates
    h = addHabit(h, 'Webinar', '2026-12-09');
    const [gym, web] = h.items;
    h = toggleHabit(h, gym.id, '2026-12-07');
    h = toggleHabit(h, gym.id, '2026-12-09');
    h = toggleHabit(h, web.id, '2026-12-09');
    h = toggleHabit(h, web.id, '2026-12-09'); // unticked again
    h = removeHabit(h, gym.id, '2026-12-10');
    expect(h.items).toHaveLength(2);
    expect(habitsOn(h, '2026-12-10').map((x) => x.title)).toEqual(['Webinar']);
    // 7th: gym 1/1 · 8th: gym 0/1 · 9th: gym 1/1 + webinar 0/1 · 10th: webinar 0/1
    expect(habitScore(h, ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'])).toEqual({ done: 2, due: 5 });
    // Removing a habit on the day it was added drops it completely.
    expect(removeHabit(h, web.id, '2026-12-09').items.map((x) => x.title)).toEqual(['Gym']);
  });
});

describe('today-only goals', () => {
  it('leave the list the next day but keep their tick, and can be made daily again', async () => {
    const { addHabit, habitsOn, setDaily, toggleHabit, habitScore } = await import('../habits/habits');
    let h = addHabit({ items: [], done: {} }, 'Gym', '2026-12-31');
    h = addHabit(h, 'EOY review', '2026-12-31', false);
    const eoy = h.items[1].id;
    h = toggleHabit(h, eoy, '2026-12-31');
    expect(habitsOn(h, '2026-12-31').map((x) => x.title)).toEqual(['Gym', 'EOY review']);
    expect(habitsOn(h, '2027-01-01').map((x) => x.title)).toEqual(['Gym']);
    expect(habitScore(h, ['2026-12-31'])).toEqual({ done: 1, due: 2 });
    expect(habitsOn(setDaily(h, eoy, '2026-12-31', true), '2027-01-01')).toHaveLength(2);
  });
});
