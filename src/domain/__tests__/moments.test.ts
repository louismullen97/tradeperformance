import { describe, expect, it } from 'vitest';
import { appendUpdate, decisionSummary, localIsoNow, momentDay, momentsOn, momentTime, momentType, parseUpdates, type Moment } from '../moments/moments';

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
  updates: null,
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

describe('Moment updates', () => {
  it('appends lines that read back the same', () => {
    let log = appendUpdate(null, { time: '10:32', emotions: ['Confident'], text: 'Broke out,\nentering' });
    log = appendUpdate(log, { time: '10:40', emotions: [], text: 'Took it' });
    expect(log).toBe('10:32 — [Confident] Broke out, entering\n10:40 — Took it');
    expect(parseUpdates(log)).toEqual([
      { time: '10:32', emotions: ['Confident'], text: 'Broke out, entering' },
      { time: '10:40', emotions: [], text: 'Took it' },
    ]);
  });
});

describe('Decisions', () => {
  it('counts settled skips and the R kept or left', () => {
    const d = (type: Moment['type'], outcome: string | null, outcomeR: number | null) => ({ ...m('2026-12-07', `${type}${outcome}${outcomeR}`), type, outcome, outcomeR });
    expect(decisionSummary([d('Avoided', 'Good skip', -1), d('Avoided', 'Missed', 2.5), d('Watching', null, null), d('Took', null, null), d('Avoided', "Didn't trigger", null)])).toEqual({
      total: 4, settled: 3, goodSkips: 1, missed: 1, noTrigger: 1, rKept: 1, rLeft: 2.5,
    });
  });
});
