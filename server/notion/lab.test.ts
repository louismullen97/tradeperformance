import { describe, expect, it } from 'vitest';
import { labColumns, optionsFrom } from './lab';

describe('lab project columns', () => {
  const journal = {
    Setup: { type: 'select', select: { options: [{ name: '2 Touch', color: 'red' }, { name: '3 Touch' }] } },
    'Entry Timeframe': { type: 'select', select: { options: [{ name: 'H4', color: 'green' }] } },
  };
  it('copies the journal choices so projects share its vocabulary', () => {
    expect(optionsFrom(journal, ['Setup', 'Setup Type'])).toEqual([{ name: '2 Touch', color: 'red' }, { name: '3 Touch' }]);
    expect(labColumns(journal).Timeframe.select.options).toEqual([{ name: 'H4', color: 'green' }]);
    expect(labColumns({}).Direction.select.options.map((o) => o.name)).toEqual(['Long', 'Short']);
  });
});
