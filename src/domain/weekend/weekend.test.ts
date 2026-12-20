import { describe, expect, it } from 'vitest';
import { blankEntry, blankWeekend, carryOver, compareWeek, dayFor, fromStored, nextWeek, weekNumber, weekOf } from './weekend';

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
