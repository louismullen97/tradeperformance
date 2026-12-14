import { describe, expect, it } from 'vitest';
import { loadLabProjects, markLabTrades, removeLabProject, saveLabProject, type LabProject } from '../lab/projects';
import type { StandardTrade } from '../trades/types';

const mem = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};
const p: LabProject = { datasetId: 'ds1', name: 'Trade recaps', verdict: 'Testing', created: '2026-12-14' };
const t = (status?: string, source?: string) => ({ id: 'x', source: { datasetId: 'ds1' }, optional: { trade_status: status, trade_source: source } }) as unknown as StandardTrade;

describe('lab projects', () => {
  it('saves, replaces and removes', () => {
    const s = mem();
    saveLabProject(p, s);
    saveLabProject({ ...p, verdict: 'Adopt' }, s);
    expect(loadLabProjects(s)).toEqual([{ ...p, verdict: 'Adopt' }]);
    removeLabProject('ds1', s);
    expect(loadLabProjects(s)).toEqual([]);
  });

  it('keeps project trades out of live stats, named after the project', () => {
    const [a, b, c] = markLabTrades([t('taken'), t(undefined, 'Mentor A'), t('open')], 'ds1', [p]);
    expect(a.optional).toMatchObject({ trade_status: 'backtest', trade_source: 'Trade recaps' });
    expect(b.optional.trade_source).toBe('Mentor A');
    expect(c.optional.trade_status).toBe('open');
    expect(markLabTrades([t('taken')], 'other', [p])[0].optional.trade_status).toBe('taken');
  });
});

describe('project balance', () => {
  it('turns net P/L % into money from the starting balance', async () => {
    const { projectBalance } = await import('../lab/projects');
    expect(projectBalance({ ...p, balance: 100000 }, 2.5)).toBe(102500);
    expect(projectBalance(p, 2.5)).toBeNull();
  });
});
