import { describe, expect, it } from 'vitest';
import { appendUpdate, decisionSummary, feelingsByType, localIsoNow, momentDay, momentsOn, momentTime, momentType, parseUpdates, type Moment } from '../moments/moments';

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
  updates: null, tradeId: null,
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

describe('Insights by emotion', () => {
  const s = (id: string, emotions: string[], outcome: string | null, outcomeR: number | null = null): Moment => ({ ...m('2026-12-07', id), type: 'Avoided', emotions, outcome, outcomeR });
  it('gives a verdict only with enough settled skips', async () => {
    const { emotionInsights } = await import('../moments/moments');
    const rows = emotionInsights([
      s('1', ['Hesitant'], 'Missed', 2), s('2', ['Hesitant'], 'Missed', 1), s('3', ['Hesitant', 'News risk'], 'Missed'), s('4', ['Hesitant'], 'Good skip'),
      s('5', ['News risk'], 'Good skip', 1), s('6', ['News risk'], 'Good skip'), s('7', ['Calm'], 'Good skip'), s('8', ['Calm'], null),
    ]);
    expect(rows.map((r) => [r.emotion, r.verdict, r.goodSkips, r.missed, r.rLeft])).toEqual([
      ['Hesitant', 'holding_back', 1, 3, 3],
      ['News risk', 'protecting', 2, 1, 0],
      ['Calm', 'too_few', 1, 0, 0],
    ]);
  });
});

describe('Old you', () => {
  it('takes every good skip as a loss (1R when none was entered)', async () => {
    const { oldYouEquity } = await import('../moments/moments');
    const skip = (day: string, outcome: string, outcomeR: number | null) => ({ ...m(day, `${day}${outcome}`), type: 'Avoided' as const, outcome, outcomeR });
    const res = oldYouEquity(new Map([['2026-12-01', 2], ['2026-12-03', -1]]), [skip('2026-12-01', 'Good skip', 1.5), skip('2026-12-02', 'Good skip', null), skip('2026-12-02', 'Missed', 3), skip('2026-11-20', 'Good skip', 1)], '2026-12-01', '2026-12-07');
    expect(res).toEqual({
      points: [
        { date: '2026-12-01', you: 2, oldYou: 0.5 },
        { date: '2026-12-02', you: 2, oldYou: -0.5 },
        { date: '2026-12-03', you: 1, oldYou: -1.5 },
      ],
      skips: 2,
      kept: 2.5,
    });
  });
});

describe('Moment ↔ trade link', () => {
  it('matches Notion page ids with or without dashes', async () => {
    const { momentTrade, tradeMoment } = await import('../moments/moments');
    const trades = [{ id: 't1', source: { recordId: '2a1b3c4d-0000-1111-2222-333344445555' } }, { id: 't2', source: { recordId: 'ffff' } }];
    expect(momentTrade({ tradeId: '2a1b3c4d000011112222333344445555' }, trades)?.id).toBe('t1');
    expect(momentTrade({ tradeId: null }, trades)).toBeUndefined();
    const linked = { ...m('2026-12-08', 'x'), tradeId: '2A1B3C4D-0000-1111-2222-333344445555' };
    expect(tradeMoment('2a1b3c4d000011112222333344445555', [m('2026-12-08', 'y'), linked])?.id).toBe('x');
  });
});

describe('feelingsByType', () => {
  it('counts feelings per Moment type, most common first, skipping untagged types', () => {
    const rows = feelingsByType([
      { ...m('a'), type: 'Avoided', emotions: ['Fearful', 'FOMO'] },
      { ...m('b'), type: 'Avoided', emotions: ['Fearful'] },
      { ...m('c'), type: 'Took', emotions: ['Calm'] },
      { ...m('d'), type: 'Thought' },
    ]);
    expect(rows).toEqual([
      { type: 'Avoided', total: 2, feelings: [{ emotion: 'Fearful', count: 2 }, { emotion: 'FOMO', count: 1 }] },
      { type: 'Took', total: 1, feelings: [{ emotion: 'Calm', count: 1 }] },
    ]);
  });
});
