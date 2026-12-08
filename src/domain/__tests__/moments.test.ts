import { describe, expect, it } from 'vitest';
import { localIsoNow, momentDay, momentsOn, momentTime, momentType, type Moment } from '../moments/moments';

const m = (loggedAt: string, id = loggedAt): Moment => ({
  id,
  loggedAt,
  type: 'Watching',
  title: null,
  pair: null,
  setup: null,
  emotions: [],
  thoughts: null,
  actingOnIt: null,
  profitableResponse: null,
  outcome: null,
  outcomeR: null,
  source: { kind: 'notion', datasetId: 'd', datasetName: 'Daily Log', recordId: id },
});

describe('Moments', () => {
  it('reads loose type spellings', () => {
    expect(['Took it', 'skipped', 'Watching', 'feeling tired', 'Avoid'].map(momentType)).toEqual(['Took', 'Avoided', 'Watching', 'Thought', 'Avoided']);
  });
  it("keeps the trader's local time when saving and reading back", () => {
    const iso = localIsoNow(new Date(2026, 11, 8, 9, 7));
    expect(iso).toMatch(/^2026-12-08T09:07:00[+-]\d{2}:\d{2}$/);
    expect(momentDay(m(iso))).toBe('2026-12-08');
    expect(momentTime(m(iso))).toBe('09:07');
  });
  it("lists a day's moments in time order; a bare date has no time", () => {
    const day = momentsOn([m(localIsoNow(new Date(2026, 11, 8, 14, 0))), m('2026-12-07'), m(localIsoNow(new Date(2026, 11, 8, 8, 30)))], '2026-12-08');
    expect(day.map((x) => momentTime(x))).toEqual(['08:30', '14:00']);
    expect(momentTime(m('2026-12-07'))).toBeNull();
  });
});
