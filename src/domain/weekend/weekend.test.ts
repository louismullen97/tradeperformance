import { describe, expect, it } from 'vitest';
import { blankEntry, pageToEntries, pairAtStart, blankWeekend, carryOver, compareWeek, dayFor, fromStored, nextWeek, quarterGaps, weekNumber, weekOf } from './weekend';

const e = (pair: string, bias: 'Long' | 'Short' | null = null) => ({ ...blankEntry(pair), bias });

describe('weekend forecast', () => {
  it('works out the week, its number and which page opens', () => {
    expect(weekOf(new Date(2026, 11, 18))).toBe('2026-12-21'); // Fri
    expect(weekOf(new Date(2026, 11, 20))).toBe('2026-12-21'); // Sun
    expect(weekOf(new Date(2026, 11, 24))).toBe('2026-12-21'); // Thu
    expect(weekNumber('2026-12-21')).toBe(52);
    expect(weekNumber('2026-12-28')).toBe(53);
    expect(weekNumber('2027-01-04')).toBe(1);
    expect([18, 19, 20, 22].map((d) => dayFor(new Date(2026, 11, d)))).toEqual(['fri', 'sat', 'sun', 'fri']);
    expect(nextWeek([], new Date(2026, 11, 19))).toBe('2026-12-21');
    expect(nextWeek(['2026-12-21'], new Date(2026, 11, 19))).toBe('2026-12-28');
    expect(nextWeek(['2026-11-30'], new Date(2026, 11, 19))).toBe('2026-12-21');
  });

  it('compares Mark with your latest page', () => {
    const w = blankWeekend('2026-12-21');
    w.sheets.fri = [e('EUR USD', 'Long'), e('USD CAD', 'Long')];
    w.sheets.sat = [e('eurusd', 'Short'), e('GBP JPY', 'Long')]; // Saturday changed its mind and dropped USD CAD
    w.sheets.sun = [e('EUR USD', 'Long'), e('GBP JPY', 'Long'), e('AUD USD', 'Short')];
    expect(compareWeek(w).map((r) => [r.pair, r.result])).toEqual([
      ['EUR USD', 'different'],
      ['GBP JPY', 'agree'],
      ['AUD USD', 'missed'],
    ]);
    w.sheets.sat = [];
    expect(compareWeek(w).map((r) => r.result)).toEqual(['agree', 'missed', 'missed', 'mine']);
  });

  it('carries Friday into Saturday without its notes, and reads the first version', () => {
    const fri = [{ ...e('EUR USD', 'Long'), setup: '3 Touch', text: 'note' }, e('')];
    expect(carryOver(fri)).toMatchObject([{ pair: 'EUR USD', bias: 'Long', setup: '3 Touch', text: '' }]);
    const old = fromStored({ weekOf: 'x', rows: [{ pair: 'EUR USD', bias: 'Short', why: 'HVA', mark: { bias: 'Long', note: 'push first' } }, { pair: 'AUD USD', bias: null, fromMark: true, mark: { bias: 'Short', note: '' } }] }, '2026-12-21');
    expect(old.sheets.fri.map((x) => [x.pair, x.bias, x.text])).toEqual([['EUR USD', 'Short', 'HVA']]);
    expect(old.sheets.sun.map((x) => x.pair)).toEqual(['EUR USD', 'AUD USD']);
  });
});

describe('quarterly gaps', () => {
  it('counts gap parts and alignment across the quarter only', () => {
    const week = (weekOf: string, mine: [string, 'Long' | 'Short'][], mark: [string, 'Long' | 'Short'][]) => {
      const w = blankWeekend(weekOf);
      w.sheets.sat = mine.map(([p, b]) => e(p, b));
      w.sheets.sun = mark.map(([p, b]) => e(p, b));
      return w;
    };
    const a = week('2027-01-04', [['EUR USD', 'Long']], [['EUR USD', 'Short'], ['AUD USD', 'Long']]);
    a.gaps = { 'EUR USD': { parts: ['Structure'], note: '3rd leg' }, 'AUD USD': { parts: ['Structure', 'Location'], note: '' } };
    const b = week('2027-01-11', [['GBP JPY', 'Long']], [['GBP JPY', 'Long']]);
    const outside = week('2027-04-05', [], [['EUR USD', 'Long']]);
    outside.gaps = { 'EUR USD': { parts: ['Timing'], note: '' } };
    const q = quarterGaps([b, outside, a], '2027-01-01', '2027-03-31');
    expect(q.weeks).toBe(2);
    expect(q.parts).toEqual([{ part: 'Structure', n: 2 }, { part: 'Location', n: 1 }]);
    expect(q.alignment).toEqual([{ weekOf: '2027-01-04', aligned: 0, total: 2 }, { weekOf: '2027-01-11', aligned: 1, total: 1 }]);
    expect(q.notes.map((x) => x.pair)).toEqual(['EUR USD', 'AUD USD']);
  });
});

describe('a Knowledge forecast page as weekend entries', () => {
  const p = (text: string, children: unknown[] = [], type = 'paragraph') => ({ type, content: [{ type: 'text', text }], children });
  it('finds pairs at the start of short lines only', () => {
    expect(pairAtStart('EUR/USD – long')).toBe('EUR USD');
    expect(pairAtStart('## gbpjpy')).toBe('GBP JPY');
    expect(pairAtStart('1. NAS100 bearish')).toBe('NAS100');
    expect(pairAtStart('The market looks heavy')).toBe('');
    expect(pairAtStart('USDOLLAR')).toBe('');
  });
  it('splits by pair, keeps notes, guesses direction and loses nothing', () => {
    const doc = [
      p('Overall: risk off this week'),
      p('EUR/USD', [p('Bearish into the weekly level')], 'heading'),
      p('Wait for the 4H close'),
      { type: 'image', props: { url: '/x.png' }, children: [] },
      p('GBPJPY'),
      p('Long above the range'),
    ];
    const out = pageToEntries(doc);
    expect(out.map((e) => [e.pair, e.bias])).toEqual([['', null], ['EUR USD', 'Short'], ['GBP JPY', 'Long']]);
    expect(out[1].doc).toHaveLength(3);
    expect(out[1].text).toContain('Wait for the 4H close');
    expect(out[2].text).toBe('Long above the range');
  });
});
