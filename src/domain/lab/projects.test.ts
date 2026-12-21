import { describe, expect, it } from 'vitest';
import type { StandardTrade } from '../trades/types';
import { liveOpen, projectCopies, type LabProject } from './projects';

const projects = [{ datasetId: 'lab', name: 'Stop crop RRE', verdict: 'Testing', created: '2026-12-01' }] as LabProject[];
const t = (id: string, datasetId: string, pair = 'AUDUSD') =>
  ({ id, currency_pair: pair, trade_date: '2026-12-21T09:00', source: { datasetId }, optional: { trade_status: 'open' } }) as unknown as StandardTrade;

describe('a live trade also logged as a test', () => {
  const live = t('a', 'journal');
  const copy = t('b', 'lab');
  it('shows once in live open trades', () => expect(liveOpen([live, copy], projects)).toEqual([live]));
  it('finds its project copy to close with it, not other pairs', () => {
    expect(projectCopies(live, [live, copy, t('c', 'lab', 'GBPJPY')], projects)).toEqual([copy]);
    expect(projectCopies(copy, [live, copy], projects)).toEqual([]);
  });
});
