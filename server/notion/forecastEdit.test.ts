import { describe, expect, it } from 'vitest';
import { editableLines } from './forecast';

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
