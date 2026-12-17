import { describe, expect, it } from 'vitest';
import { editableLines } from './forecast';
import { parseForecastDay, parseForecastLines, parseForecastUpdates } from '../../src/domain/forecast/forecast';

const page = [
  'The day',
  'CPI at 8:30, stay patient',
  '[image] https://x/day.png\t',
  '',
  'Pair #1) EURUSD – Long',
  'Setups: 2 Touch',
  'My Forecasts (Screenshots)',
  '[image] https://x/eu.png\t',
  'Wait for the retest',
  'Out below 1.0800',
  '',
  'Pair #2) GBPUSD – Short',
  'Plan B',
  '',
  'The day',
  'Added later',
];

describe('editableLines', () => {
  it('rewrites a pair’s setups and plan, keeping its charts, label and divider', () => {
    expect(editableLines(page, { index: 0, pair: 'EURUSD' })).toEqual({ head: 4, drop: [5, 8, 9], images: [7] });
  });
  it('refuses when the pair at that place changed', () => {
    expect(editableLines(page, { index: 0, pair: 'GBPUSD' })).toBeNull();
  });
  it('rewrites every day note and merges extra day headings into the first', () => {
    expect(editableLines(page, { day: true })).toEqual({ head: 0, drop: [1, 14, 15], images: [2] });
  });
});

describe('updates through the day', () => {
  const lines = ['The day', 'Calm open', '', 'Pair #1) EURUSD – Long', 'plan a', '', 'Update · 13:15', 'Dollar turned', '[image] https://x/u.png\t', '', 'Update · 15:40', 'Out for the day'];
  it('reads each update apart from the pairs and the day', () => {
    expect(parseForecastLines(lines)).toEqual([{ pair: 'EURUSD', bias: 'Long', setups: [], plan: 'plan a', charts: 0 }]);
    expect(parseForecastDay(lines)?.notes).toBe('Calm open');
    expect(parseForecastUpdates(lines)).toEqual([
      { time: '13:15', notes: 'Dollar turned', charts: 1, images: [{ url: 'https://x/u.png' }] },
      { time: '15:40', notes: 'Out for the day', charts: 0 },
    ]);
  });
  it('edits one update, and a pair stops where an update starts', () => {
    expect(editableLines(lines, { update: 0 })).toEqual({ head: 6, drop: [7], images: [8] });
    expect(editableLines(lines, { update: 2 })).toBeNull();
    expect(editableLines(lines, { index: 0, pair: 'EURUSD' })).toEqual({ head: 3, drop: [4], images: [] });
  });
});
